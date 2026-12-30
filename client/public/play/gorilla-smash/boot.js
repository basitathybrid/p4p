// P4P Games startup, adapted from the automatic Knockout Kang ident.
// Progress represents settled visual groups plus visible presentation time.
export class StartupIntro {
  constructor({ intro, progress, fill, percent, status, reducedMotion = false, onReady = () => {} }) {
    Object.assign(this, { intro, progress, fill, percent, status, onReady });
    this.duration = reducedMotion ? .1 : 2.5;
    this.fadeDuration = reducedMotion ? .01 : .45;
    this.age = 0;
    this.fadeRemaining = null;
    this.completed = 0;
    this.total = 14;
    this.value = 0;
    this.assetsReady = false;
    this.dismissed = false;
    this.failed = false;
    this.visible = true;
    this.intro.dataset.state = 'loading';
    this.intro.hidden = false;
    this._paint();
  }

  setAssetProgress(completed, total) {
    if (this.failed || this.dismissed) return;
    if (!Number.isFinite(completed) || !Number.isFinite(total) || total <= 0) return;
    this.total = Math.max(1, total);
    this.completed = Math.max(this.completed, Math.min(this.total, Math.max(0, completed)));
    this._paint();
  }

  assetsSettled() {
    if (this.failed || this.dismissed) return;
    this.assetsReady = true;
    this.completed = this.total;
    this._paint();
  }

  setVisible(visible) {
    this.visible = Boolean(visible);
    this.intro.classList.toggle('is-suspended', !this.visible);
  }

  update(dt, visible = true) {
    this.setVisible(visible);
    if (this.failed || this.dismissed || !this.visible) return;
    const elapsed = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.age += elapsed;
    this._paint();
    if (this.fadeRemaining !== null) {
      this.fadeRemaining = Math.max(0, this.fadeRemaining - elapsed);
      if (this.fadeRemaining <= 1e-8) {
        this.dismissed = true;
        this.intro.hidden = true;
        this.intro.dataset.state = 'complete';
        this.onReady();
      }
      return;
    }
    if (this.assetsReady && this.age >= this.duration) {
      this.status.textContent = 'READY TO PLAY.';
      this.intro.dataset.state = 'leaving';
      this.intro.classList.add('is-leaving');
      this.fadeRemaining = this.fadeDuration;
    }
  }

  fail() {
    if (this.failed || this.dismissed) return;
    this.failed = true;
    this.intro.dataset.state = 'error';
    this.intro.classList.remove('is-leaving');
    this.status.textContent = 'The palace could not open. Reload to try again.';
    this.progress.setAttribute('aria-valuetext', `Startup interrupted at ${this.value} percent`);
  }

  _paint() {
    if (this.failed || this.dismissed) return;
    const presentation = Math.min(1, this.age / this.duration);
    const complete = this.assetsReady && presentation >= 1;
    const value = complete ? 100 : Math.min(99, Math.floor(90 * this.completed / this.total + 10 * presentation));
    this.value = Math.max(this.value, value);
    this.progress.setAttribute('aria-valuenow', String(this.value));
    this.progress.setAttribute('aria-valuetext', `${this.value} percent${complete ? ', ready to play' : ''}`);
    this.percent.textContent = `${this.value}%`;
    this.fill.style.width = `${this.value}%`;
  }
}

// A missing cover leaves the existing dark lobby fallback usable.
export function loadStartupImage(src, { timeoutMs = 12000 } = {}) {
  return new Promise(resolve => {
    const image = new Image();
    let settled = false;
    const finish = loaded => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(loaded);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    image.src = src;
  });
}
