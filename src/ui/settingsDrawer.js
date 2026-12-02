import { PACKS } from '../styles/styles.js';

/**
 * Slide-over Settings Drawer Controller:
 * mirror, smoothing strength, sound feedback, camera select, style pack, debug overlay.
 */
export class SettingsDrawer {
  constructor(els, initialSettings, callbacks) {
    this.drawerEl = els.drawerEl;
    this.backdropEl = els.backdropEl;
    this.mirrorInput = els.mirrorInput;
    this.smoothingInput = els.smoothingInput;
    this.smoothingValEl = els.smoothingValEl;
    this.soundInput = els.soundInput;
    this.debugInput = els.debugInput;
    this.cameraSelect = els.cameraSelect;
    this.packSelect = els.packSelect;

    this.settings = { ...initialSettings };
    this.callbacks = callbacks;

    this._populatePacks();
    this._syncUI();
    this._bindEvents(els.openBtn, els.closeBtn);
  }

  _populatePacks() {
    this.packSelect.innerHTML = '';
    for (const pack of PACKS) {
      const opt = document.createElement('option');
      opt.value = pack.id;
      opt.textContent = pack.label;
      this.packSelect.appendChild(opt);
    }
  }

  _syncUI() {
    this.mirrorInput.checked = this.settings.mirror;
    this.smoothingInput.value = String(this.settings.smoothing);
    this.smoothingValEl.textContent = `${Math.round(this.settings.smoothing * 100)}%`;
    this.soundInput.checked = this.settings.sound;
    this.debugInput.checked = this.settings.debug;
    this.packSelect.value = this.settings.pack;
  }

  setCameras(devices, activeDeviceId) {
    this.cameraSelect.innerHTML = '';
    if (!devices.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Default / Demo Feed';
      this.cameraSelect.appendChild(opt);
      return;
    }
    for (const dev of devices) {
      const opt = document.createElement('option');
      opt.value = dev.deviceId;
      opt.textContent = dev.label;
      if (dev.deviceId === activeDeviceId) opt.selected = true;
      this.cameraSelect.appendChild(opt);
    }
  }

  open() {
    this.drawerEl.classList.add('is-open');
    this.backdropEl.classList.add('is-open');
  }

  close() {
    this.drawerEl.classList.remove('is-open');
    this.backdropEl.classList.remove('is-open');
  }

  _bindEvents(openBtn, closeBtn) {
    openBtn?.addEventListener('click', () => this.open());
    closeBtn?.addEventListener('click', () => this.close());
    this.backdropEl?.addEventListener('click', () => this.close());

    this.mirrorInput.addEventListener('change', () => {
      this.settings.mirror = this.mirrorInput.checked;
      this.callbacks.onChange?.(this.settings, 'mirror');
    });

    this.smoothingInput.addEventListener('input', () => {
      this.settings.smoothing = parseFloat(this.smoothingInput.value);
      this.smoothingValEl.textContent = `${Math.round(this.settings.smoothing * 100)}%`;
      this.callbacks.onChange?.(this.settings, 'smoothing');
    });

    this.soundInput.addEventListener('change', () => {
      this.settings.sound = this.soundInput.checked;
      this.callbacks.onChange?.(this.settings, 'sound');
    });

    this.debugInput.addEventListener('change', () => {
      this.settings.debug = this.debugInput.checked;
      this.callbacks.onChange?.(this.settings, 'debug');
    });

    this.packSelect.addEventListener('change', () => {
      this.settings.pack = this.packSelect.value;
      this.callbacks.onChange?.(this.settings, 'pack');
    });

    this.cameraSelect.addEventListener('change', () => {
      this.settings.deviceId = this.cameraSelect.value;
      this.callbacks.onCameraChange?.(this.settings.deviceId);
    });
  }
}
