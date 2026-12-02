import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

/**
 * MediaPipe HandLandmarker wrapper (numHands: 2, VIDEO mode, GPU with CPU fallback).
 * Preallocates landmark buffers to avoid GC pressure in the 30+ FPS frame loop.
 */
export class HandTracker {
  constructor() {
    this.landmarker = null;
    this.delegate = 'GPU';
    this.ready = false;
    this._lastTimestamp = -1;
    this._syntheticHands = null;

    // Preallocated buffers for up to 2 hands x 21 landmarks
    this._screenHands = [
      Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 })),
      Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 })),
    ];
    this._handedness = ['', ''];
    this._result = {
      hands: [],
      handedness: [],
      count: 0,
    };
  }

  async init() {
    const vision = await FilesetResolver.forVisionTasks('/wasm');
    const modelAssetPath = '/models/hand_landmarker.task';

    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
      this.delegate = 'GPU';
    } catch (gpuErr) {
      console.warn('[FrameFX] GPU delegate unavailable, falling back to CPU:', gpuErr);
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
      this.delegate = 'CPU';
    }

    this.ready = true;
  }

  /**
   * Inject synthetic hands (in screen-normalized 0..1 coordinates) for demo/testing.
   * Pass null to resume real MediaPipe detection.
   */
  setSyntheticHands(hands) {
    this._syntheticHands = hands;
  }

  /**
   * Detects hands in the video frame and writes screen-space landmarks into preallocated arrays.
   * @param {HTMLVideoElement} video
   * @param {number} timestampMs
   * @param {{ mirror: boolean, scaleX: number, scaleY: number, offsetX: number, offsetY: number }} view
   */
  detect(video, timestampMs, view) {
    if (this._syntheticHands) {
      const count = Math.min(2, this._syntheticHands.length);
      this._result.hands.length = count;
      this._result.handedness.length = count;
      this._result.count = count;
      for (let h = 0; h < count; h++) {
        const src = this._syntheticHands[h].landmarks;
        const dst = this._screenHands[h];
        for (let i = 0; i < 21; i++) {
          dst[i].x = src[i].x;
          dst[i].y = src[i].y;
          dst[i].z = src[i].z || 0;
        }
        this._result.hands[h] = dst;
        this._result.handedness[h] = this._syntheticHands[h].handedness || (h === 0 ? 'Left' : 'Right');
      }
      return this._result;
    }

    if (!this.ready || !this.landmarker || !video || video.readyState < 2) {
      this._result.hands.length = 0;
      this._result.handedness.length = 0;
      this._result.count = 0;
      return this._result;
    }

    // MediaPipe requires strictly monotonically increasing timestamps
    const ts = timestampMs > this._lastTimestamp ? timestampMs : this._lastTimestamp + 1;
    this._lastTimestamp = ts;

    const raw = this.landmarker.detectForVideo(video, ts);
    const landmarksList = raw?.landmarks || [];
    const handednessList = raw?.handedness || [];
    const count = Math.min(2, landmarksList.length);

    this._result.hands.length = count;
    this._result.handedness.length = count;
    this._result.count = count;

    const { mirror, scaleX, scaleY, offsetX, offsetY } = view;

    for (let h = 0; h < count; h++) {
      const src = landmarksList[h];
      const dst = this._screenHands[h];
      for (let i = 0; i < 21; i++) {
        const lm = src[i];
        const mx = mirror ? 1.0 - lm.x : lm.x;
        dst[i].x = (mx - offsetX) / scaleX;
        dst[i].y = (lm.y - offsetY) / scaleY;
        dst[i].z = lm.z;
      }
      this._result.hands[h] = dst;
      this._result.handedness[h] = handednessList[h]?.[0]?.categoryName || '';
    }

    return this._result;
  }

  dispose() {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
    this.ready = false;
  }
}
