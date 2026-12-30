/** Gorilla Smash: original sampled music and effects with gesture-safe playback. */
const FILES = Object.freeze({
  music: './assets/audio/battle-loop.mp3?v=9',
  effects: './assets/audio/combat-effects.mp3?v=9',
});
// These small character/theme clips are optional and never hold up core sound.
const EXTRA_FILES = Object.freeze({
  golemRoar: './assets/audio/golem-roar.mp3?v=9',
  frostfangRoar: './assets/audio/frostfang-roar.mp3?v=9',
  rage: './assets/audio/power-rage.mp3?v=9',
  thunder: './assets/audio/power-thunder.mp3?v=9',
  frost: './assets/audio/power-frost.mp3?v=9',
  meteor: './assets/audio/power-meteor.mp3?v=9',
  titan: './assets/audio/power-titan.mp3?v=9',
});
// Measured onset offsets skip the generated clips' short quiet lead-ins.
const EXTRA_CUES = Object.freeze({
  golemRoar: { offset: .28, gain: .88 },
  frostfangRoar: { offset: .18, gain: .88 },
  rage: { offset: .08, gain: .88 },
  thunder: { offset: .15, gain: 1.18 },
  frost: { offset: .08, gain: 1.18 },
  meteor: { offset: 0, gain: .88 },
  titan: { offset: 0, gain: .94 },
});
// Use only the measured, audible cues in the original Sound effect sheet.
const CUES = Object.freeze({
  punch: { offset: .035, duration: .48, gain: 1.65, rate: 1 },
  kick: { offset: 2.045, duration: 1.22, gain: .85, rate: 1 },
  slam: { offset: 2.045, duration: 1.22, gain: 1.05, rate: .68 },
  rage: { offset: 6, duration: 1.78, gain: .85, rate: .92 },
  land: { offset: 10.015, duration: .43, gain: 1.1, rate: .9 },
  step: { offset: 10.015, duration: .3, gain: .25, rate: 1.2 },
});

export class GameAudio {
  constructor({ onStateChange = () => {} } = {}) {
    this.onStateChange = onStateChange;
    this.enabled = true;
    this.active = false;
    this.context = null;
    this.musicBuffer = null;
    this.effectsBuffer = null;
    this._raw = {};
    this.extraBuffers = {};
    this._extraRaw = {};
    this._extraFailed = new Set();
    this._extraDecodes = new Map();
    this._extraLoadPromise = null;
    this._extraLoading = false;
    this._suppressLegacyRage = false;
    this._loading = false;
    this._loadPromise = null;
    this._decodePromise = null;
    this._resumePromise = null;
    this._attempted = false;
    this._failed = false;
    this._destroyed = false;
    this._musicSource = null;
    this._musicOffset = 0;
    this._musicStartedAt = 0;
    this._voices = new Set();
    this._lastCue = new Map();
    this._contextFactory = globalThis.AudioContext || globalThis.webkitAudioContext;
  }

  get status() {
    return {
      enabled: this.enabled,
      supported: Boolean(this._contextFactory),
      active: this.active,
      unlocked: this.context?.state === 'running',
      loading: this._loading,
      ready: Boolean(this.musicBuffer || this.effectsBuffer),
      musicReady: Boolean(this.musicBuffer),
      effectsReady: Boolean(this.effectsBuffer),
      playingMusic: Boolean(this._musicSource),
      needsGesture: this.enabled && this._attempted && this.context?.state !== 'running',
      failed: this._failed,
      optionalReadyCount: Object.keys(this.extraBuffers).length,
      optionalFailed: this._extraFailed.size > 0,
    };
  }

  _notify() {
    try { this.onStateChange(this.status); } catch { /* Sound UI cannot stop the game. */ }
  }

  preload() {
    void this._preloadExtras();
    if (this._loadPromise || this._destroyed) return this._loadPromise || Promise.resolve();
    this._loading = true;
    this._notify();
    this._loadPromise = Promise.allSettled(Object.entries(FILES).map(async ([key, url]) => {
      if (this[key + 'Buffer'] || this._raw[key]) return;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timeout = setTimeout(() => controller?.abort(), 15000);
      try {
        const response = await fetch(url, { signal: controller?.signal, credentials: 'same-origin' });
        if (!response.ok) throw new Error('Audio asset unavailable');
        const bytes = await response.arrayBuffer();
        if (!bytes.byteLength) throw new Error('Empty audio asset');
        if (!this._destroyed) this._raw[key] = bytes;
      } finally { clearTimeout(timeout); }
    })).then(results => {
      this._loading = false;
      this._failed = results.some(result => result.status === 'rejected');
      this._notify();
    });
    return this._loadPromise;
  }

  _preloadExtras() {
    if (this._extraLoadPromise || this._destroyed) return this._extraLoadPromise || Promise.resolve();
    this._extraLoading = true;
    this._extraLoadPromise = Promise.allSettled(Object.entries(EXTRA_FILES).map(async ([key, url]) => {
      if (this.extraBuffers[key]) return;
      try {
        if (!this._extraRaw[key]) {
          const controller = typeof AbortController === 'function' ? new AbortController() : null;
          const timeout = setTimeout(() => controller?.abort(), 12000);
          try {
            const response = await fetch(url, { signal: controller?.signal, credentials: 'same-origin' });
            if (!response.ok) throw new Error('Optional sound unavailable');
            const bytes = await response.arrayBuffer();
            if (!bytes.byteLength) throw new Error('Empty optional sound');
            if (!this._destroyed) this._extraRaw[key] = bytes;
          } finally { clearTimeout(timeout); }
        }
        await this._decodeExtra(key);
      } catch { if (!this._destroyed) this._extraFailed.add(key); }
    })).then(() => { this._extraLoading = false; if (!this._destroyed) this._notify(); });
    return this._extraLoadPromise;
  }

  _decodeExtra(key) {
    if (this._destroyed || !this.context || !this._extraRaw[key] || this.extraBuffers[key]) return Promise.resolve();
    if (this._extraDecodes.has(key)) return this._extraDecodes.get(key);
    const context = this.context;
    const pending = Promise.resolve().then(() => context.decodeAudioData(this._extraRaw[key].slice(0))).then(buffer => {
      if (!buffer.duration || !Number.isFinite(buffer.duration)) throw new Error('Invalid optional sound');
      if (!this._destroyed && this.context === context) { this.extraBuffers[key] = buffer; this._extraFailed.delete(key); this._notify(); }
    }).catch(() => { if (!this._destroyed) this._extraFailed.add(key); });
    this._extraDecodes.set(key, pending);
    return pending;
  }

  _decodeExtras() { return Promise.all(Object.keys(EXTRA_FILES).map(key => this._decodeExtra(key))); }

  _retryExtras() {
    if (!this._extraFailed.size || this._extraLoading || this._destroyed) return;
    for (const key of this._extraFailed) { delete this._extraRaw[key]; this._extraDecodes.delete(key); }
    this._extraFailed.clear();
    this._extraLoadPromise = null;
    void this._preloadExtras();
  }

  _createContext() {
    if (this.context || !this._contextFactory || this._destroyed) return;
    const context = new this._contextFactory();
    this.context = context;
    this.masterGain = context.createGain();
    this.musicGain = context.createGain();
    this.effectsGain = context.createGain();
    this.compressor = context.createDynamicsCompressor();
    this.masterGain.gain.value = this.enabled ? .85 : 0;
    this.musicGain.gain.value = .48;
    this.effectsGain.gain.value = .82;
    this.compressor.threshold.value = -8;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = .004;
    this.compressor.release.value = .12;
    this.musicGain.connect(this.masterGain);
    this.effectsGain.connect(this.masterGain);
    this.masterGain.connect(this.compressor);
    this.compressor.connect(context.destination);
    context.onstatechange = () => {
      if (this._destroyed) return;
      if (context.state !== 'running') this.resetEffects();
      this._syncMusic();
      this._notify();
    };
    // Prime the output in the same tap that creates/resumes the context.
    const prime = context.createBufferSource();
    prime.buffer = context.createBuffer(1, 1, context.sampleRate);
    prime.connect(this.masterGain);
    prime.onended = () => prime.disconnect();
    prime.start();
  }

  unlock() {
    if (!this.enabled || this._destroyed) return Promise.resolve(false);
    this._attempted = true;
    try {
      this._createContext();
      if (!this.context) { this._failed = true; this._notify(); return Promise.resolve(false); }
      // Do not await fetching or fullscreen before resume: mobile browsers need
      // this call to remain inside the user's Play/Resume/Sound gesture.
      const resumed = this.context.state === 'running' ? Promise.resolve() : this.context.resume();
      void this._decodeExtras();
      this._resumePromise = Promise.resolve(resumed).then(async () => {
        await this._decode();
        this._syncMusic();
        this._notify();
        return this.context?.state === 'running';
      }).catch(() => { this._notify(); return false; });
      return this._resumePromise;
    } catch {
      this._failed = true;
      this._notify();
      return Promise.resolve(false);
    }
  }

  retry() {
    if (this._destroyed || !this.enabled) return Promise.resolve(false);
    this._retryExtras();
    if (this._failed && !this._loading) {
      this._loadPromise = null;
      this._decodePromise = null;
      for (const key of Object.keys(FILES)) if (!this[key + 'Buffer']) delete this._raw[key];
      this._failed = false;
    }
    return this.unlock();
  }

  _decode() {
    if (this._decodePromise || !this.context || this._destroyed) return this._decodePromise || Promise.resolve();
    const context = this.context;
    this._decodePromise = this.preload().then(async () => {
      if (this._destroyed) return;
      const results = await Promise.allSettled(Object.entries(FILES).map(async ([key]) => {
        if (this[key + 'Buffer']) return;
        if (!this._raw[key]) throw new Error('Audio asset unavailable');
        const buffer = await context.decodeAudioData(this._raw[key].slice(0));
        if (!buffer.duration || !Number.isFinite(buffer.duration)) throw new Error('Invalid audio duration');
        if (!this._destroyed && this.context === context) this[key + 'Buffer'] = buffer;
      }));
      this._failed = results.some(result => result.status === 'rejected');
      this._syncMusic();
      this._notify();
    }).catch(() => { this._failed = true; this._notify(); });
    return this._decodePromise;
  }

  setEnabled(value) {
    this.enabled = Boolean(value);
    if (this.masterGain && this.context) this.masterGain.gain.setValueAtTime(this.enabled ? .85 : 0, this.context.currentTime);
    if (!this.enabled) this.resetEffects();
    else this._retryExtras();
    this._syncMusic();
    this._notify();
  }

  setActive(value, { restart = false } = {}) {
    if (restart) { this._stopMusic(false); this._musicOffset = 0; this.resetEffects(); }
    this.active = Boolean(value);
    if (!this.active) this.resetEffects();
    this._syncMusic();
    this._notify();
  }

  _syncMusic() {
    if (this._destroyed || !this.active || !this.enabled || this.context?.state !== 'running' || !this.musicBuffer) {
      this._stopMusic();
      return;
    }
    if (this._musicSource) return;
    try {
      const source = this.context.createBufferSource();
      source.buffer = this.musicBuffer;
      source.loop = true;
      source.connect(this.musicGain);
      this._musicOffset %= this.musicBuffer.duration;
      this._musicStartedAt = this.context.currentTime;
      source.start(0, this._musicOffset);
      this._musicSource = source;
    } catch { this._failed = true; }
  }

  _stopMusic(keepPosition = true) {
    const source = this._musicSource;
    if (!source) return;
    this._musicSource = null;
    if (keepPosition && this.musicBuffer && this.context) {
      this._musicOffset = (this._musicOffset + Math.max(0, this.context.currentTime - this._musicStartedAt)) % this.musicBuffer.duration;
    }
    try { source.stop(); } catch {}
    try { source.disconnect(); } catch {}
  }

  resetEffects() {
    for (const voice of [...this._voices]) this._stopVoice(voice);
    this._voices.clear();
    this._lastCue.clear();
    this._suppressLegacyRage = false;
    if (this.musicGain && this.context) {
      this.musicGain.gain.cancelScheduledValues(this.context.currentTime);
      this.musicGain.gain.setValueAtTime(.48, this.context.currentTime);
    }
  }

  _stopVoice(voice) {
    this._voices.delete(voice);
    try { voice.source.stop(); } catch {}
    try { voice.source.disconnect(); voice.gain.disconnect(); voice.pan?.disconnect(); } catch {}
  }

  _stopTagged(tag) { for (const voice of [...this._voices]) if (voice.tag === tag) this._stopVoice(voice); }

  _play(name, options = {}) { return this._playBuffer(this.effectsBuffer, name, CUES[name], options); }

  _playExtra(name, options = {}) {
    const buffer = this.extraBuffers[name];
    if (!buffer) return false;
    const profile = EXTRA_CUES[name] || { offset: 0, gain: .88 };
    return this._playBuffer(buffer, 'extra:' + name + (options.tag || ''), { ...profile, duration: buffer.duration - profile.offset, rate: 1 }, { fadeOut: .12, priority: true, ...options });
  }

  _playBuffer(buffer, name, cue, { gain = 1, rate = 1, x = 600, throttle = .07, wallDuration = Infinity, fadeOut = 0, tag = '', priority = false } = {}) {
    const context = this.context;
    if (!cue || !buffer || !this.enabled || !this.active || this._destroyed || context?.state !== 'running') return false;
    const now = context.currentTime;
    if (now - (this._lastCue.get(name) ?? -Infinity) < throttle) return false;
    if (this._voices.size >= 10) {
      const replace = priority && [...this._voices].find(voice => !voice.priority);
      if (!replace) return false;
      this._stopVoice(replace);
    }
    const speed = Math.max(.35, Math.min(2, cue.rate * (Number.isFinite(rate) ? rate : 1)));
    const duration = Math.min(cue.duration, buffer.duration - cue.offset, Math.max(0, wallDuration) * speed);
    if (!(duration > 0)) return false;
    let voice;
    try {
      const source = context.createBufferSource(), level = context.createGain();
      source.buffer = buffer;
      source.playbackRate.value = speed;
      const volume = cue.gain * gain;
      level.gain.value = volume;
      if (fadeOut > 0) {
        const end = now + duration / speed, fade = Math.min(fadeOut, duration / speed * .35);
        level.gain.setValueAtTime(volume, now);
        level.gain.setValueAtTime(volume, end - fade);
        level.gain.linearRampToValueAtTime(0, end);
      }
      const pan = context.createStereoPanner?.();
      if (pan) { pan.pan.value = Math.max(-.65, Math.min(.65, ((Number.isFinite(x) ? x : 600) - 600) / 700)); source.connect(level); level.connect(pan); pan.connect(this.effectsGain); }
      else { source.connect(level); level.connect(this.effectsGain); }
      voice = { source, gain: level, pan, tag, priority };
      this._voices.add(voice);
      source.onended = () => { this._voices.delete(voice); try { source.disconnect(); level.disconnect(); pan?.disconnect(); } catch {} };
      source.start(0, cue.offset, duration);
      this._lastCue.set(name, now);
      return true;
    } catch {
      if (voice) { this._voices.delete(voice); try { voice.source.disconnect(); voice.gain.disconnect(); voice.pan?.disconnect(); } catch {} }
      return false;
    }
  }

  _powerIntro(event, expectLegacy = false) {
    if (!this.enabled || !this.active || this._destroyed || this.context?.state !== 'running') return;
    this.resetEffects();
    const variant = Number.isInteger(event.variant) ? Math.max(0, Math.min(2, event.variant)) : 0;
    const duration = Math.max(.2, Math.min(2.6, event.duration || 2.05));
    const played = this._playExtra(event.power, { x: event.x, rate: [1, .96, 1.04][variant], gain: [1, .93, 1.04][variant], wallDuration: duration, throttle: .3, tag: 'power-intro' });
    if (!played) {
      const rates = { rage: 1, thunder: .92, frost: 1.35, meteor: .7, titan: .55 };
      this._play(event.power === 'rage' ? 'rage' : event.power === 'frost' ? 'kick' : 'slam', { x: event.x, gain: .8, rate: rates[event.power] || 1, wallDuration: duration, fadeOut: .1, throttle: .3, priority: true, tag: 'power-intro' });
    }
    this._suppressLegacyRage = expectLegacy && event.power === 'rage';
    if (this.musicGain && this.context) { const now = this.context.currentTime; this.musicGain.gain.setValueAtTime(.14, now); this.musicGain.gain.linearRampToValueAtTime(.48, now + duration); }
  }

  handleEvent(event) {
    switch (event.type) {
      case 'spinKickStart': case 'dodge': this._play('kick', { x: event.x, gain: .48, rate: 1.2, throttle: .15 }); break;
      case 'spinKickImpact': this._play('punch', { x: event.x, gain: 1.2, rate: .8 }); break;
      case 'punchImpact': this._play('punch', { x: event.x, gain: .55, rate: 1.12 }); break;
      case 'hit': this._play('punch', { x: event.x, gain: event.enemyType === 'scarab' ? .7 : 1, rate: event.enemyType === 'scarab' ? 1.5 : .9 }); break;
      case 'playerHit': this._play('punch', { x: event.x, gain: 1.05, rate: .74 }); break;
      case 'enemyAttack': this._play(event.attackKind === 'kick' || event.attackKind === 'charge' ? 'kick' : event.attackKind === 'quake' ? 'slam' : 'punch', { x: event.x, gain: event.attackKind === 'quake' ? .7 : .45, rate: event.attackKind === 'quake' ? .8 : 1.08, throttle: .12 }); break;
      case 'slam': this._play('slam', { x: event.x, gain: event.beat === 2 ? 1.1 : .9, throttle: .14 }); this._play('punch', { x: event.x, gain: 1.25, rate: .65 }); break;
      case 'chestBeat': this._play('punch', { x: event.x, gain: .72, rate: .58, throttle: .12 }); break;
      case 'giantImpact': this._play('slam', { x: event.x, gain: .85, rate: .8, throttle: .15 }); break;
      case 'giantStep': this._play('land', { x: event.x, gain: event.enemyType === 'golem' ? .55 : .38, rate: .78, throttle: .18 }); break;
      case 'giantRoar': {
        const tag = 'giant:' + event.id;
        if ([...this._voices].some(voice => voice.tag === tag)) break;
        const options = { x: event.x, wallDuration: Math.max(.1, Math.min(2.2, event.duration || 1.4)), gain: .85, fadeOut: .13, tag, throttle: .12, priority: true };
        if (!this._playExtra(event.enemyType === 'golem' ? 'golemRoar' : 'frostfangRoar', options)) this._play('rage', { ...options, rate: event.enemyType === 'golem' ? .78 : 1.16 });
        break;
      }
      case 'giantTauntEnd': case 'enemyDeath': this._stopTagged('giant:' + event.id); break;
      case 'enemyLand': if (!event.interrupted) this._play('slam', { x: event.x, gain: .65, throttle: .15 }); break;
      case 'land': this._play('land', { x: event.x, throttle: .15 }); break;
      case 'footstep': this._play('step', { x: event.x, throttle: .15 }); break;
      case 'rageStart':
        if (this._suppressLegacyRage) { this._suppressLegacyRage = false; break; }
        this._powerIntro({ ...event, power: 'rage', duration: event.duration || 1.9 });
        break;
      case 'rage': this._play('slam', { x: event.x, gain: 1.2, rate: .8, throttle: .2 }); break;
      case 'powerStart': this._powerIntro(event, true); break;
      case 'powerActivated':
        if (event.power !== 'rage') this._play(event.power === 'frost' ? 'kick' : 'slam', { x: event.x, gain: .9, rate: event.power === 'frost' ? 1.25 : .82, throttle: .2 });
        break;
      case 'powerPulse':
        this._play(event.power === 'thunder' ? 'punch' : event.power === 'frost' ? 'kick' : 'slam', { x: event.targetX ?? event.x, gain: event.power === 'thunder' ? .65 : .48, rate: event.power === 'thunder' ? 1.55 : event.power === 'frost' ? 1.35 : .78, throttle: .2 });
        break;
    }
  }

  destroy() {
    this.active = false;
    this._destroyed = true;
    this._stopMusic(false);
    this.resetEffects();
    if (this.context) { this.context.onstatechange = null; try { Promise.resolve(this.context.close()).catch(() => {}); } catch {} }
  }
}
