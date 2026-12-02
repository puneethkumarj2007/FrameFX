/**
 * Camera & Microphone Manager for FrameFX.
 * Handles getUserMedia, device switching, graceful mic/camera fallbacks,
 * and low-frequency scene luminance checks for low-light warnings.
 */

export class CameraManager {
  constructor(videoEl) {
    this.video = videoEl;
    this.stream = null;
    this.audioTrack = null;
    this.videoTrack = null;
    this.isDemoMode = false;
    this._demoRaf = 0;
    this._demoCanvas = null;

    // Tiny offscreen canvas for periodic low-light checks (16x16)
    this._lumaCanvas = document.createElement('canvas');
    this._lumaCanvas.width = 16;
    this._lumaCanvas.height = 16;
    this._lumaCtx = this._lumaCanvas.getContext('2d', { willReadFrequently: true });
    this._lastLumaCheck = 0;
    this.isLowLight = false;
  }

  async start({ deviceId = '', withAudio = true } = {}) {
    this.stop();
    this.isDemoMode = false;

    const videoConstraints = {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, min: 20 },
      facingMode: deviceId ? undefined : 'user',
      deviceId: deviceId ? { exact: deviceId } : undefined,
    };

    const audioConstraints = withAudio
      ? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        }
      : false;

    let stream = null;
    let micGranted = false;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: audioConstraints,
      });
      micGranted = withAudio && stream.getAudioTracks().length > 0;
    } catch (err) {
      // If audio caused rejection or NotFoundError, retry video-only
      if (withAudio && err?.name !== 'NotAllowedError') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false,
          });
        } catch (videoErr) {
          throw this._classifyError(videoErr);
        }
      } else if (withAudio && err?.name === 'NotAllowedError') {
        // User might have blocked mic or both; try video-only once
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false,
          });
        } catch (videoErr) {
          throw this._classifyError(videoErr);
        }
      } else {
        throw this._classifyError(err);
      }
    }

    this.stream = stream;
    this.videoTrack = stream.getVideoTracks()[0] || null;
    this.audioTrack = stream.getAudioTracks()[0] || null;

    this.video.srcObject = stream;
    this.video.muted = true;
    await this.video.play();

    return {
      micGranted,
      deviceId: this.videoTrack?.getSettings()?.deviceId || '',
      width: this.video.videoWidth || 1280,
      height: this.video.videoHeight || 720,
    };
  }

  /**
   * Starts a procedural animated studio feed (used when no physical camera exists
   * or during automated verification).
   */
  async startDemoFeed() {
    this.stop();
    this.isDemoMode = true;

    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    this._demoCanvas = canvas;

    let t = 0;
    const drawFrame = () => {
      if (!this.isDemoMode) return;
      t += 0.03;

      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.5, '#1e293b');
      grad.addColorStop(1, '#312e81');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // High-contrast studio geometric subject for shader visual richness
      for (let i = 0; i < 6; i++) {
        const x = 640 + Math.cos(t * 0.7 + i * 1.05) * 280;
        const y = 360 + Math.sin(t * 0.9 + i * 0.9) * 160;
        const r = 70 + 25 * Math.sin(t + i);
        const orb = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 8, x, y, r);
        orb.addColorStop(0, i % 2 === 0 ? '#f8fafc' : '#fde047');
        orb.addColorStop(0.5, i % 2 === 0 ? '#38bdf8' : '#f43f5e');
        orb.addColorStop(1, 'rgba(15,23,42,0.1)');
        ctx.fillStyle = orb;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Portrait silhouette center
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(640, 290, 74, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.roundRect(535, 378, 210, 240, 48);
      ctx.fill();

      // Grid lines so perspective / pixel / CRT / edge filters show crisp detail
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      for (let gx = 80; gx < canvas.width; gx += 120) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, canvas.height);
        ctx.stroke();
      }

      this._demoRaf = requestAnimationFrame(drawFrame);
    };
    drawFrame();

    const stream = canvas.captureStream(30);
    this.stream = stream;
    this.video.srcObject = stream;
    this.video.muted = true;
    await this.video.play();

    return {
      micGranted: false,
      deviceId: 'demo',
      width: 1280,
      height: 720,
    };
  }

  async listVideoDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'videoinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Camera ${idx + 1}`,
      }));
  }

  /**
   * Checks average scene brightness at most once per second to detect low light.
   */
  checkLowLight(nowMs) {
    if (nowMs - this._lastLumaCheck < 1000) return this.isLowLight;
    this._lastLumaCheck = nowMs;

    if (!this.video || this.video.readyState < 2 || this.isDemoMode) {
      this.isLowLight = false;
      return false;
    }

    this._lumaCtx.drawImage(this.video, 0, 0, 16, 16);
    const data = this._lumaCtx.getImageData(0, 0, 16, 16).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    const avgNorm = sum / (256 * 255);
    this.isLowLight = avgNorm < 0.15;
    return this.isLowLight;
  }

  stop() {
    this.isDemoMode = false;
    if (this._demoRaf) {
      cancelAnimationFrame(this._demoRaf);
      this._demoRaf = 0;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.videoTrack = null;
    this.audioTrack = null;
    if (this.video) {
      this.video.srcObject = null;
    }
  }

  _classifyError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return Object.assign(new Error('Camera access was denied. Allow camera permission in your browser to use FrameFX.'), {
        code: 'PERMISSION_DENIED',
      });
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return Object.assign(new Error('No webcam was detected on this device.'), {
        code: 'NO_DEVICE',
      });
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return Object.assign(new Error('Your camera is currently in use by another application.'), {
        code: 'IN_USE',
      });
    }
    return Object.assign(new Error(err?.message || 'Unable to access camera.'), {
      code: 'UNKNOWN',
    });
  }
}
