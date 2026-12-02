/**
 * Onboarding Screen Controller: handles camera + mic permission flow,
 * animated gesture guide, and clear error/demo fallback handling.
 */

export class OnboardingScreen {
  constructor(els, { onStartCamera, onStartDemo }) {
    this.rootEl = els.rootEl;
    this.startBtn = els.startBtn;
    this.demoBtn = els.demoBtn;
    this.errorBox = els.errorBox;
    this.loadingEl = els.loadingEl;
    this.onStartCamera = onStartCamera;
    this.onStartDemo = onStartDemo;

    this.startBtn.addEventListener('click', () => this._handleStartCamera());
    this.demoBtn.addEventListener('click', () => this._handleStartDemo());
  }

  async _handleStartCamera() {
    this.setError('');
    this.setLoading(true, 'Initializing camera & MediaPipe hand tracking...');
    try {
      await this.onStartCamera();
      this.hide();
    } catch (err) {
      this.setError(
        `${err.message} You can retry camera access or launch Studio Demo Mode to test filters and gestures.`
      );
    } finally {
      this.setLoading(false);
    }
  }

  async _handleStartDemo() {
    this.setError('');
    this.setLoading(true, 'Starting Studio Demo & HandLandmarker...');
    try {
      await this.onStartDemo();
      this.hide();
    } catch (err) {
      this.setError(err.message || 'Failed to launch Studio Demo.');
    } finally {
      this.setLoading(false);
    }
  }

  setLoading(loading, text = '') {
    this.startBtn.disabled = loading;
    this.demoBtn.disabled = loading;
    if (this.loadingEl) {
      this.loadingEl.textContent = text;
      this.loadingEl.classList.toggle('hidden', !loading);
    }
  }

  setError(message) {
    if (!this.errorBox) return;
    this.errorBox.textContent = message;
    this.errorBox.classList.toggle('hidden', !message);
  }

  show() {
    this.rootEl.classList.remove('hidden');
  }

  hide() {
    this.rootEl.classList.add('hidden');
  }
}
