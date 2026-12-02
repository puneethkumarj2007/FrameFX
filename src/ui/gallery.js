/**
 * Bottom Capture Gallery Strip for FrameFX.
 * Stores PNG snapshots of the framed region with preview lightbox & PNG download.
 */

export class CaptureGallery {
  constructor({ stripEl, listEl, countEl, lightboxEl, lightboxImgEl, lightboxMetaEl }) {
    this.stripEl = stripEl;
    this.listEl = listEl;
    this.countEl = countEl;
    this.lightboxEl = lightboxEl;
    this.lightboxImgEl = lightboxImgEl;
    this.lightboxMetaEl = lightboxMetaEl;
    this.items = [];

    this.lightboxEl?.addEventListener('click', (e) => {
      if (e.target === this.lightboxEl || e.target.closest('[data-close-lightbox]')) {
        this.closeLightbox();
      }
    });
  }

  addCapture(dataUrl, styleName) {
    if (!dataUrl) return;
    const item = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dataUrl,
      styleName,
      createdAt: new Date(),
    };
    this.items.unshift(item);
    if (this.items.length > 24) {
      this.items.pop();
    }
    this.render();
  }

  clear() {
    this.items = [];
    this.render();
  }

  removeItem(id) {
    this.items = this.items.filter((i) => i.id !== id);
    this.render();
  }

  downloadItem(item) {
    const a = document.createElement('a');
    a.href = item.dataUrl;
    const slug = item.styleName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `framefx-${slug}-${item.id}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  openLightbox(item) {
    if (!this.lightboxEl) return;
    this.lightboxImgEl.src = item.dataUrl;
    this.lightboxMetaEl.textContent = `${item.styleName} · ${item.createdAt.toLocaleTimeString()}`;
    this.lightboxEl.classList.remove('hidden');
    this.lightboxEl.dataset.currentId = item.id;
  }

  closeLightbox() {
    this.lightboxEl?.classList.add('hidden');
  }

  render() {
    const hasItems = this.items.length > 0;
    this.stripEl.classList.toggle('is-empty', !hasItems);
    this.countEl.textContent = String(this.items.length);

    this.listEl.innerHTML = '';
    for (const item of this.items) {
      const card = document.createElement('div');
      card.className = 'gallery-thumb';
      card.title = `${item.styleName} — click to inspect`;

      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = `${item.styleName} capture`;
      img.addEventListener('click', () => this.openLightbox(item));

      const badge = document.createElement('span');
      badge.className = 'gallery-thumb-label';
      badge.textContent = item.styleName;

      const dlBtn = document.createElement('button');
      dlBtn.className = 'gallery-thumb-dl';
      dlBtn.type = 'button';
      dlBtn.title = 'Download PNG';
      dlBtn.textContent = '↓';
      dlBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.downloadItem(item);
      });

      card.append(img, badge, dlBtn);
      this.listEl.appendChild(card);
    }
  }
}
