/**
 * Web Audio API finger-snap transient detector.
 * Filters out low-frequency voice/room noise using a 1.4 kHz high-pass filter,
 * then detects sharp, short energy spikes with a 600ms cooldown.
 */

export class AudioSnapDetector {
  constructor({ cooldownMs = 600 } = {}) {
    this.cooldownMs = cooldownMs;
    this.ctx = null;
    this.analyser = null;
    this.source = null;
    this.filter = null;
    this.buffer = null;
    this.enabled = false;

    this._baselineRms = 0.012;
    this._lastTriggerMs = -Infinity;
    this._inSpike = false;
  }

  async attachStream(stream) {
    this.dispose();
    if (!stream || stream.getAudioTracks().length === 0) {
      this.enabled = false;
      return false;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.source = this.ctx.createMediaStreamSource(stream);
    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'highpass';
    this.filter.frequency.value = 1400;
    this.filter.Q.value = 0.7;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.buffer = new Float32Array(this.analyser.fftSize);

    this.source.connect(this.filter);
    this.filter.connect(this.analyser);
    this.enabled = true;
    return true;
  }

  /**
   * Call once per animation frame (zero allocation).
   * Returns `true` if a sharp snap transient is detected.
   */
  poll(nowMs) {
    if (!this.enabled || !this.analyser) return false;

    this.analyser.getFloatTimeDomainData(this.buffer);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < this.buffer.length; i++) {
      const s = this.buffer[i];
      const abs = s < 0 ? -s : s;
      if (abs > peak) peak = abs;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / this.buffer.length);

    // Slowly adapt noise floor when not spiking
    if (!this._inSpike) {
      this._baselineRms = this._baselineRms * 0.94 + rms * 0.06;
    }

    const threshold = Math.max(0.08, this._baselineRms * 4.5);
    let triggered = false;

    if (peak > threshold && rms > 0.018) {
      if (!this._inSpike && nowMs - this._lastTriggerMs >= this.cooldownMs) {
        this._lastTriggerMs = nowMs;
        triggered = true;
      }
      this._inSpike = true;
    } else if (peak < threshold * 0.45) {
      this._inSpike = false;
    }

    return triggered;
  }

  dispose() {
    this.enabled = false;
    if (this.source) {
      try { this.source.disconnect(); } catch {}
      this.source = null;
    }
    if (this.filter) {
      try { this.filter.disconnect(); } catch {}
      this.filter = null;
    }
    if (this.ctx) {
      try { this.ctx.close(); } catch {}
      this.ctx = null;
    }
    this.analyser = null;
    this.buffer = null;
  }
}
