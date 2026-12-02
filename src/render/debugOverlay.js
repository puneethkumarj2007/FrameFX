/**
 * Optional 2D Debug Overlay canvas for hand landmarks, bone connections,
 * and active quad corners.
 */

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export class DebugOverlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.enabled = false;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.clear();
    }
  }

  resize(width, height) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  draw(hands, quad, gestureState) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    for (let hi = 0; hi < hands.length; hi++) {
      const lm = hands[hi];
      ctx.strokeStyle = hi === 0 ? 'rgba(56, 189, 248, 0.85)' : 'rgba(244, 114, 182, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let c = 0; c < HAND_CONNECTIONS.length; c++) {
        const [a, b] = HAND_CONNECTIONS[c];
        ctx.moveTo(lm[a].x * w, lm[a].y * h);
        ctx.lineTo(lm[b].x * w, lm[b].y * h);
      }
      ctx.stroke();

      for (let i = 0; i < lm.length; i++) {
        const isFrameTip = i === 4 || i === 8;
        ctx.fillStyle = isFrameTip ? '#facc15' : '#ffffff';
        ctx.beginPath();
        ctx.arc(lm[i].x * w, lm[i].y * h, isFrameTip ? 5.5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (quad && gestureState?.frameActive) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(quad[0].x * w, quad[0].y * h);
      ctx.lineTo(quad[1].x * w, quad[1].y * h);
      ctx.lineTo(quad[2].x * w, quad[2].y * h);
      ctx.lineTo(quad[3].x * w, quad[3].y * h);
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);

      const labels = ['TL', 'TR', 'BR', 'BL'];
      ctx.font = '600 11px ui-monospace, monospace';
      for (let i = 0; i < 4; i++) {
        const px = quad[i].x * w;
        const py = quad[i].y * h;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(px + 6, py - 14, 22, 16);
        ctx.fillStyle = '#fde047';
        ctx.fillText(labels[i], px + 9, py - 2);
      }
    }
  }
}
