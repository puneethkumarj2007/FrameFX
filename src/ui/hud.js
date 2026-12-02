/**
 * Top-right Glassmorphism HUD + Status Pill + Toast notifications.
 */

export class HudController {
  constructor(els) {
    this.styleNameEl = els.styleNameEl;
    this.stylePackEl = els.stylePackEl;
    this.hintEl = els.hintEl;
    this.statusPillEl = els.statusPillEl;
    this.statusTextEl = els.statusTextEl;
    this.fpsEl = els.fpsEl;
    this.flashEl = els.flashEl;
    this.fistMeterEl = els.fistMeterEl;
    this.toastEl = els.toastEl;

    this._toastTimer = 0;
    this._lastStatus = '';
    this._lastFpsUpdate = 0;
  }

  setStyle(style, packLabel) {
    this.styleNameEl.textContent = `Style: ${style.name}`;
    if (this.stylePackEl) {
      this.stylePackEl.textContent = packLabel || style.pack;
    }
  }

  updateStatus({ message, lowLight, effectsEnabled, frameActive, fistProgress, fps, nowMs }) {
    let displayMsg = message;
    if (lowLight && !displayMsg) {
      displayMsg = 'Low light detected · brighter lighting improves tracking';
    }

    if (displayMsg !== this._lastStatus) {
      this._lastStatus = displayMsg;
      if (displayMsg) {
        this.statusTextEl.textContent = displayMsg;
        this.statusPillEl.classList.remove('is-hidden');
      } else {
        this.statusPillEl.classList.add('is-hidden');
      }
    }

    this.statusPillEl.classList.toggle('is-off', !effectsEnabled);
    this.statusPillEl.classList.toggle('is-active', frameActive && effectsEnabled);

    if (this.fistMeterEl) {
      this.fistMeterEl.style.transform = `scaleX(${fistProgress.toFixed(3)})`;
      this.fistMeterEl.style.opacity = fistProgress > 0.05 ? '1' : '0';
    }

    if (this.fpsEl && nowMs - this._lastFpsUpdate > 400) {
      this._lastFpsUpdate = nowMs;
      this.fpsEl.textContent = `${Math.round(fps)} FPS`;
    }
  }

  triggerFlash() {
    if (!this.flashEl) return;
    this.flashEl.classList.remove('is-flashing');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('is-flashing');
  }

  showToast(text, durationMs = 2000) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('is-visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
    }, durationMs);
  }
}
