import { dist2D, orderQuadCorners } from './geometry.js';

/**
 * Pure, unit-testable Gesture State Machine for FrameFX.
 *
 * Supported gestures:
 *  - Finger Frame (two L-shapes): activates quad viewport from 4 fingertips (2 thumbs + 2 index tips)
 *  - Snap (audio transient OR thumb–middle pinch-and-release): cycles next style (600ms cooldown)
 *  - Closed Fist (held >= 400ms): turns effects OFF; re-opening finger frame turns effects ON
 *  - Capture (both index fingertips pinched together): captures framed region (re-armed on release)
 */

export const DEFAULT_GESTURE_CONFIG = {
  fistHoldMs: 400,
  snapCooldownMs: 600,
  pinchReleaseWindowMs: 450,
  captureCooldownMs: 900,
  frameGraceMs: 180,
  minQuadArea: 0.004,
};

function getPalmScale(lm) {
  return Math.max(0.03, dist2D(lm[0], lm[9]));
}

/**
 * Checks whether a single hand forms an L-shape (thumb + index extended and spread).
 */
export function isHandLShape(lm) {
  if (!lm || lm.length < 21) return false;
  const scale = getPalmScale(lm);

  const thumbAbducted = dist2D(lm[4], lm[5]) > 0.45 * scale;
  const thumbExtended = dist2D(lm[4], lm[0]) > dist2D(lm[2], lm[0]) * 1.05;
  const indexExtended =
    dist2D(lm[8], lm[0]) > dist2D(lm[6], lm[0]) * 1.06 &&
    dist2D(lm[8], lm[5]) > 0.5 * scale;
  const spread = dist2D(lm[4], lm[8]) > 0.42 * scale;

  return thumbAbducted && thumbExtended && indexExtended && spread;
}

/**
 * Checks whether a single hand is a closed fist (all fingertips curled near palm).
 */
export function isHandClosedFist(lm) {
  if (!lm || lm.length < 21) return false;
  const scale = getPalmScale(lm);

  // Palm center approx midpoint between wrist (0) and middle MCP (9)
  const palmX = (lm[0].x + lm[9].x) * 0.5;
  const palmY = (lm[0].y + lm[9].y) * 0.5;
  const palmCenter = { x: palmX, y: palmY };

  const tips = [8, 12, 16, 20];
  const pips = [6, 10, 14, 18];
  let tipPalmSum = 0;

  for (let i = 0; i < 4; i++) {
    const tip = lm[tips[i]];
    const pip = lm[pips[i]];
    const tipWrist = dist2D(tip, lm[0]);
    const pipWrist = dist2D(pip, lm[0]);
    if (tipWrist > pipWrist * 1.18) {
      return false;
    }
    tipPalmSum += dist2D(tip, palmCenter);
  }

  const avgTipPalm = tipPalmSum * 0.25;
  const thumbTucked = dist2D(lm[4], lm[9]) < 0.78 * scale;
  return avgTipPalm < 0.74 * scale && thumbTucked;
}

/**
 * Checks thumb-middle pinch state on a single hand for landmark snap fallback.
 */
function getThumbMiddleRatio(lm) {
  const scale = getPalmScale(lm);
  return dist2D(lm[4], lm[12]) / scale;
}

export class GestureStateMachine {
  constructor(config = {}) {
    this.cfg = { ...DEFAULT_GESTURE_CONFIG, ...config };

    this.effectsEnabled = true;
    this.frameActive = false;
    this.handCount = 0;

    this._fistStartMs = -1;
    this._turnedOffByFist = false;
    this._lastSnapMs = -Infinity;
    this._lastFrameMs = -Infinity;
    this._lastCaptureMs = -Infinity;
    this._captureArmed = true;

    // Per-hand thumb-middle pinch tracking for landmark snap fallback
    this._pinchStartMs = [-1, -1];

    // Preallocated quad buffers (no per-frame allocations)
    this.quad = [
      { x: 0.25, y: 0.25 },
      { x: 0.75, y: 0.25 },
      { x: 0.75, y: 0.75 },
      { x: 0.25, y: 0.75 },
    ];
    this.lastStableQuad = [
      { x: 0.25, y: 0.25 },
      { x: 0.75, y: 0.25 },
      { x: 0.75, y: 0.75 },
      { x: 0.25, y: 0.75 },
    ];
    this._hasStableQuad = false;

    this._output = {
      handCount: 0,
      frameActive: false,
      effectsEnabled: true,
      snapTriggered: false,
      snapSource: null,
      fistProgress: 0,
      fistJustTriggered: false,
      captureTriggered: false,
      statusMessage: '',
      quad: this.quad,
      captureQuad: this.lastStableQuad,
    };
  }

  reset() {
    this.effectsEnabled = true;
    this.frameActive = false;
    this._fistStartMs = -1;
    this._turnedOffByFist = false;
    this._pinchStartMs[0] = -1;
    this._pinchStartMs[1] = -1;
    this._captureArmed = true;
    this._hasStableQuad = false;
  }

  /**
   * Advances gesture state for the current frame.
   *
   * @param {Array<Array<{x:number,y:number,z?:number}>>} hands 0..2 hands in screen coords [0..1]
   * @param {number} nowMs Monotonic timestamp in milliseconds
   * @param {{ audioSnap?: boolean }} [signals]
   */
  update(hands, nowMs, signals = {}) {
    const out = this._output;
    out.snapTriggered = false;
    out.snapSource = null;
    out.fistJustTriggered = false;
    out.captureTriggered = false;
    out.fistProgress = 0;

    const count = hands ? hands.length : 0;
    this.handCount = count;
    out.handCount = count;

    // 1. Check closed fist on either hand (held >= 400ms turns effects OFF)
    let anyFist = false;
    for (let i = 0; i < count; i++) {
      if (isHandClosedFist(hands[i])) {
        anyFist = true;
        break;
      }
    }

    if (anyFist) {
      if (this._fistStartMs < 0) {
        this._fistStartMs = nowMs;
      }
      const held = nowMs - this._fistStartMs;
      out.fistProgress = Math.min(1, held / this.cfg.fistHoldMs);
      if (held >= this.cfg.fistHoldMs && this.effectsEnabled) {
        this.effectsEnabled = false;
        this._turnedOffByFist = true;
        out.fistJustTriggered = true;
      }
    } else {
      this._fistStartMs = -1;
      out.fistProgress = 0;
    }

    // 2. Check two-hand Finger Frame (two L-shapes)
    let validFrameNow = false;
    if (!anyFist && count === 2) {
      const h0 = hands[0];
      const h1 = hands[1];
      if (isHandLShape(h0) && isHandLShape(h1)) {
        const { valid } = orderQuadCorners(
          h0[4],
          h0[8],
          h1[4],
          h1[8],
          this.quad,
          this.cfg.minQuadArea
        );
        if (valid) {
          validFrameNow = true;
          this._lastFrameMs = nowMs;

          // Re-open effects when user forms an open frame after turning off via fist
          if (this._turnedOffByFist) {
            this.effectsEnabled = true;
            this._turnedOffByFist = false;
          }
        }
      }
    }

    // Brief grace period (~180ms) prevents flicker if a single tracking frame drops
    if (validFrameNow) {
      this.frameActive = true;
    } else if (this.frameActive && nowMs - this._lastFrameMs <= this.cfg.frameGraceMs && !anyFist) {
      this.frameActive = true;
    } else {
      this.frameActive = false;
    }

    // 3. Index-to-index pinch detection -> Capture framed region
    if (count === 2 && this.effectsEnabled) {
      const idxDist = dist2D(hands[0][8], hands[1][8]);
      const avgScale = 0.5 * (getPalmScale(hands[0]) + getPalmScale(hands[1]));
      const pinchThreshold = Math.min(0.065, 0.36 * avgScale);
      const releaseThreshold = Math.max(0.085, 0.5 * avgScale);

      // Update lastStableQuad only while index fingers are well separated (not mid-pinch)
      if (validFrameNow && idxDist > releaseThreshold) {
        for (let i = 0; i < 4; i++) {
          this.lastStableQuad[i].x = this.quad[i].x;
          this.lastStableQuad[i].y = this.quad[i].y;
        }
        this._hasStableQuad = true;
      }

      if (idxDist < pinchThreshold && this._captureArmed && this._hasStableQuad) {
        if (nowMs - this._lastCaptureMs >= this.cfg.captureCooldownMs) {
          this._lastCaptureMs = nowMs;
          this._captureArmed = false;
          out.captureTriggered = true;
        }
      } else if (idxDist > releaseThreshold) {
        this._captureArmed = true;
      }
    } else {
      this._captureArmed = true;
      if (validFrameNow) {
        for (let i = 0; i < 4; i++) {
          this.lastStableQuad[i].x = this.quad[i].x;
          this.lastStableQuad[i].y = this.quad[i].y;
        }
        this._hasStableQuad = true;
      }
    }

    // 4. Hybrid Snap detection (audio transient OR thumb-middle pinch-and-release) with 600ms cooldown
    let landmarkSnap = false;
    for (let i = 0; i < count; i++) {
      const ratio = getThumbMiddleRatio(hands[i]);
      if (ratio < 0.33) {
        if (this._pinchStartMs[i] < 0) {
          this._pinchStartMs[i] = nowMs;
        }
      } else if (this._pinchStartMs[i] >= 0) {
        const dt = nowMs - this._pinchStartMs[i];
        if (ratio > 0.55 && dt <= this.cfg.pinchReleaseWindowMs) {
          landmarkSnap = true;
        }
        this._pinchStartMs[i] = -1;
      }
    }
    for (let i = count; i < 2; i++) {
      this._pinchStartMs[i] = -1;
    }

    const canSnap = nowMs - this._lastSnapMs >= this.cfg.snapCooldownMs;
    if (canSnap && (signals.audioSnap || landmarkSnap)) {
      this._lastSnapMs = nowMs;
      out.snapTriggered = true;
      out.snapSource = signals.audioSnap ? 'audio' : 'landmark';
    }

    // 5. Helpful status message for edge cases
    if (count === 0) {
      out.statusMessage = 'Show both hands in an L-shape frame';
    } else if (count === 1) {
      out.statusMessage = anyFist
        ? 'Fist detected · holding to turn off'
        : '1 hand detected · bring in your second hand to form a frame';
    } else if (!this.effectsEnabled) {
      out.statusMessage = 'Effects OFF · open both L-hands to resume';
    } else if (!this.frameActive) {
      out.statusMessage = 'Make an L with thumb + index on both hands';
    } else {
      out.statusMessage = '';
    }

    out.frameActive = this.frameActive;
    out.effectsEnabled = this.effectsEnabled;
    return out;
  }
}
