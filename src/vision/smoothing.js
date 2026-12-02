/**
 * Zero-allocation One-Euro Filter for smooth, low-latency 2D point tracking.
 * Eliminates high-frequency landmark jitter when hands are steady while
 * preserving fast responsiveness during rapid movement.
 */

export class OneEuroPointArray {
  /**
   * @param {number} count Number of 2D points to track (e.g. 4 quad corners)
   */
  constructor(count = 4) {
    this.count = count;
    this.xPrev = new Float64Array(count);
    this.yPrev = new Float64Array(count);
    this.dxPrev = new Float64Array(count);
    this.dyPrev = new Float64Array(count);
    this.initialized = false;
    this.lastTimeSec = 0;

    // Tunable parameters controlled by smoothing strength (0..1)
    this.minCutoff = 1.3;
    this.beta = 0.08;
    this.dCutoff = 1.0;
  }

  /**
   * @param {number} strength 0 = very responsive/light smoothing, 1 = heavy smoothing
   */
  setStrength(strength) {
    const s = Math.max(0, Math.min(1, strength));
    // Higher strength -> lower minCutoff & lower beta
    this.minCutoff = 3.2 - s * 2.5; // [3.2 .. 0.7]
    this.beta = 0.16 - s * 0.13;    // [0.16 .. 0.03]
  }

  reset() {
    this.initialized = false;
    this.dxPrev.fill(0);
    this.dyPrev.fill(0);
  }

  /**
   * Filters `points` in-place (array of {x, y} objects) at timestamp `timeMs`.
   */
  filterInPlace(points, timeMs) {
    const tSec = timeMs * 0.001;
    if (!this.initialized) {
      for (let i = 0; i < this.count; i++) {
        this.xPrev[i] = points[i].x;
        this.yPrev[i] = points[i].y;
        this.dxPrev[i] = 0;
        this.dyPrev[i] = 0;
      }
      this.lastTimeSec = tSec;
      this.initialized = true;
      return;
    }

    const dt = Math.max(1e-4, Math.min(0.2, tSec - this.lastTimeSec));
    this.lastTimeSec = tSec;

    const alphaD = this._alpha(dt, this.dCutoff);

    for (let i = 0; i < this.count; i++) {
      const px = points[i].x;
      const py = points[i].y;

      const dx = (px - this.xPrev[i]) / dt;
      const dy = (py - this.yPrev[i]) / dt;

      const edx = alphaD * dx + (1 - alphaD) * this.dxPrev[i];
      const edy = alphaD * dy + (1 - alphaD) * this.dyPrev[i];
      this.dxPrev[i] = edx;
      this.dyPrev[i] = edy;

      const cutoffX = this.minCutoff + this.beta * Math.abs(edx);
      const cutoffY = this.minCutoff + this.beta * Math.abs(edy);

      const ax = this._alpha(dt, cutoffX);
      const ay = this._alpha(dt, cutoffY);

      const fx = ax * px + (1 - ax) * this.xPrev[i];
      const fy = ay * py + (1 - ay) * this.yPrev[i];

      this.xPrev[i] = fx;
      this.yPrev[i] = fy;
      points[i].x = fx;
      points[i].y = fy;
    }
  }

  _alpha(dt, cutoff) {
    const tau = 1.0 / (2.0 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / dt);
  }
}
