/**
 * Canvas MediaRecorder wrapper for exporting .webm demo videos directly from FrameFX.
 */

export class CanvasRecorder {
  constructor(canvas, { onStateChange } = {}) {
    this.canvas = canvas;
    this.onStateChange = onStateChange;
    this.mediaRecorder = null;
    this.chunks = [];
    this.isRecording = false;
    this.startedAt = 0;
    this._timerId = 0;
  }

  static pickMimeType() {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    return candidates.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  }

  toggle() {
    if (this.isRecording) {
      this.stop();
    } else {
      this.start();
    }
  }

  start() {
    if (this.isRecording) return;
    const stream = this.canvas.captureStream(30);
    const mimeType = CanvasRecorder.pickMimeType();
    const options = mimeType ? { mimeType, videoBitsPerSecond: 5_000_000 } : undefined;

    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(stream, options);
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };
    this.mediaRecorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: mimeType || 'video/webm' });
      this._downloadBlob(blob);
      this.chunks = [];
      for (const track of stream.getTracks()) track.stop();
      this.isRecording = false;
      clearInterval(this._timerId);
      this.onStateChange?.({ isRecording: false, elapsedSec: 0, saved: true });
    };

    this.mediaRecorder.start(250);
    this.isRecording = true;
    this.startedAt = performance.now();
    this.onStateChange?.({ isRecording: true, elapsedSec: 0, saved: false });

    this._timerId = setInterval(() => {
      const elapsedSec = Math.floor((performance.now() - this.startedAt) / 1000);
      this.onStateChange?.({ isRecording: true, elapsedSec, saved: false });
    }, 500);
  }

  stop() {
    if (!this.isRecording || !this.mediaRecorder) return;
    if (this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
  }

  _downloadBlob(blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.download = `framefx-demo-${stamp}.webm`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}
