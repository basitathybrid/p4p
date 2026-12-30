// Original user-supplied champion loop / crunchy effects and existing Magnific voices.
// Public API: start(), pause(), resume(), beginKnockdown(), finish(reason, options), endCelebration(),
// unlock(), setEnabled(bool), play(name).
// voice('mrM'|'tank', 'effort'|'hurt'|'taunt'|'win'|'lose') returns whether speech started.
// Combat speech never queues. start() alone requests one ready-time intro; pause/end/mute cancel it.
// finish('win') owns MrM's victory line; finish('knockout') owns Tank's final taunt.
// finish(reason, { celebrate: true }) keeps the current loop for the host's celebration.
// Add voice: false to cue the final line later with voice(winner, 'win'), using the host's clock.
// beginKnockdown() clears combat tails/intro without ending the fight; the host gates combat
// while its nonterminal cinematic runs, then plays 'ko' at contact. No timers or speech queues.
// The host calls endCelebration() on results/menu; pause/resume never replay the final voice.
// Extra one-shot cues: powerCharge, power, duck, count, rise. rise accepts { character }.
// The charge is filtered noise, not music; power layers existing user-provided impacts.
const PUNCHES = ['punch-1', 'punch-2', 'punch-3', 'punch-4'];
const EFFECTS = { hit: PUNCHES, enemyHit: PUNCHES, block: ['block'], dodge: ['dodge'], bell: ['bell'],
  ko: ['ko'], uppercut: ['uppercut'], headbutt: ['headbutt'], elbow: ['elbow'], body: ['body'] };
const EFFECT_LEVELS = { hit: .90, enemyHit: .90, block: .84, dodge: .85, bell: .95,
  ko: .96, uppercut: .97, headbutt: .97, elbow: .94, body: .97 };
const EXTRA_CUES = new Set(['powerCharge', 'power', 'duck', 'count']);
const VOICES = {
  mrM: { intro: ['mrm-intro'], effort: ['mrm-effort-1', 'mrm-effort-2'], hurt: ['mrm-hurt'],
    taunt: ['mrm-win-1'], win: ['mrm-win-2'], lose: ['mrm-hurt'] },
  tank: { effort: ['tank-effort'], hurt: ['tank-hurt-1', 'tank-hurt-2'],
    taunt: ['tank-taunt-1', 'tank-taunt-2'], win: ['tank-taunt-2'], lose: ['tank-lose'] }
};
const FILES = [...new Set(['music', 'p4p-startup', ...Object.values(EFFECTS).flat(),
  ...Object.values(VOICES).flatMap(character => Object.values(character).flat().map(file => `voices/${file}`))])];
const AUDIO_URLS = Object.fromEntries(FILES.map(name => [name,
  new URL(`./assets/audio/${name}.mp3?v=8`, import.meta.url)]));
const MUSIC_LEVEL = .24, VOICE_LEVEL = .58;

export class FightAudio {
  constructor(onStatus = () => {}) {
    this.enabled = true;
    try { this.enabled = localStorage.getItem('mr-m-audio') !== 'off'; } catch {}
    this.onStatus = onStatus; this.context = null;
    this.raw = {}; this.buffers = {}; this.effects = new Map();
    this.playing = false; this.phase = 'idle'; this.epoch = 0;
    this.resumePhase = 'active'; this.resultHandled = false;
    this.music = null; this.musicOffset = 0; this.musicStartedAt = 0;
    this.currentVoice = null; this.voiceNextAt = 0; this.voiceLast = new Map(); this.choices = new Map();
    this.introPending = false; this.finalVoicePlayed = false; this.effectDuckUntil = 0;
    this.chargeNoise = null; this.lastCountAt = -Infinity; this.startupPlayed = false;
    this.resumePromise = null; this.decodePromise = null; this.preload = this.loadFiles();
  }
  status(value) { try { this.onStatus(value); } catch {} }
  async loadFiles() {
    const results = await Promise.allSettled(Object.entries(AUDIO_URLS).map(async ([name, url]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Audio asset unavailable');
      this.raw[name] = await response.arrayBuffer();
    }));
    if (results.some(result => result.status === 'rejected')) this.status('unavailable');
  }
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.context) {
        const ac = this.context = new (window.AudioContext || window.webkitAudioContext)();
        this.master = ac.createGain(); this.master.gain.value = .82;
        if (ac.createDynamicsCompressor) {
          const compressor = this.compressor = ac.createDynamicsCompressor();
          compressor.threshold.value = -6; compressor.knee.value = 8; compressor.ratio.value = 6;
          compressor.attack.value = .003; compressor.release.value = .12;
          this.master.connect(compressor); compressor.connect(ac.destination);
        } else this.master.connect(ac.destination);
        this.musicGain = ac.createGain(); this.musicGain.gain.value = MUSIC_LEVEL; this.musicGain.connect(this.master);
        this.effectsGain = ac.createGain(); this.effectsGain.gain.value = .95; this.effectsGain.connect(this.master);
        this.voiceGain = ac.createGain(); this.voiceGain.gain.value = VOICE_LEVEL; this.voiceGain.connect(this.master);
      }
      // Keep the resume call inside the gesture, before any await.
      this.resumePromise = Promise.resolve(this.context.resume());
      this.resumePromise.then(() => { this.syncMusic(); this.maybeIntro(); }).catch(() => this.status('gesture-required'));
      this.decodePromise ??= this.decode();
    } catch { this.status('unavailable'); }
  }
  async decode() {
    await this.preload;
    const results = await Promise.allSettled(Object.entries(this.raw).map(async ([name, data]) => {
      this.buffers[name] = await this.context.decodeAudioData(data.slice(0));
    }));
    this.status(results.length === FILES.length && results.every(result => result.status === 'fulfilled') ? 'ready' : 'unavailable');
    this.syncMusic(); this.maybeIntro();
  }
  setEnabled(value) {
    this.enabled = Boolean(value);
    try { localStorage.setItem('mr-m-audio', this.enabled ? 'on' : 'off'); } catch {}
    if (this.master) this.master.gain.setValueAtTime(this.enabled ? .82 : 0, this.context.currentTime);
    if (this.enabled) { this.unlock(); this.syncMusic(); }
    else { this.epoch++; this.introPending = false; this.stopMusic(); this.stopEffects(); this.stopVoice(); }
  }
  async startup() {
    // The brand tag is a gesture-triggered one-shot, never an autoplay backlog.
    if (this.startupPlayed || !this.enabled || this.playing || !['idle', 'finished'].includes(this.phase)) return false;
    this.startupPlayed = true;
    const epoch = this.epoch;
    this.unlock();
    try {
      await Promise.all([this.resumePromise, this.decodePromise]);
      if (this.epoch !== epoch || !this.enabled || this.playing || !['idle', 'finished'].includes(this.phase) || this.context?.state !== 'running') return false;
      return this.startEffect('startup', this.buffers['p4p-startup'], { level: .9 });
    } catch { return false; }
  }
  start() {
    this.epoch++; this.stopMusic(); this.stopEffects(); this.stopVoice();
    this.musicOffset = 0; this.playing = true; this.phase = 'active';
    this.resumePhase = 'active'; this.resultHandled = false;
    this.voiceLast.clear(); this.choices.clear(); this.voiceNextAt = 0; this.effectDuckUntil = 0;
    this.lastCountAt = -Infinity;
    this.finalVoicePlayed = false; this.introPending = this.enabled;
    this.unlock(); this.syncMusic(); this.maybeIntro();
  }
  pause() {
    this.epoch++; this.playing = false; this.introPending = false;
    if (['active', 'celebrating'].includes(this.phase)) { this.resumePhase = this.phase; this.phase = 'paused'; }
    this.stopMusic(); this.stopEffects(); this.stopVoice();
  }
  resume() {
    if (this.phase !== 'paused') return;
    this.phase = this.resumePhase === 'celebrating' ? 'celebrating' : 'active';
    this.playing = true; this.introPending = false;
    this.unlock(); this.syncMusic();
  }
  beginKnockdown() {
    if (this.phase !== 'active' || !this.playing) return false;
    this.epoch++; this.introPending = false;
    this.stopEffects(); this.stopVoice();
    return true;
  }
  finish(reason, { celebrate = false, voice = true } = {}) {
    if (this.resultHandled) {
      // A plain finish also closes an active/paused celebration for older hosts.
      if (!celebrate && (this.phase === 'celebrating' ||
          (this.phase === 'paused' && this.resumePhase === 'celebrating'))) this.endCelebration();
      return;
    }
    this.resultHandled = true; this.epoch++; this.introPending = false;
    const celebrating = Boolean(celebrate && ['win', 'knockout'].includes(reason));
    this.phase = celebrating ? 'celebrating' : 'finished'; this.resumePhase = this.phase;
    this.playing = celebrating; this.stopEffects('powerCharge'); this.stopVoice(); // Leave the final impact/bell tail.
    if (celebrating) this.syncMusic(); else this.stopMusic();
    if (voice && reason === 'win') this.speak('mrM', 'win', true);
    else if (voice && reason === 'knockout') this.speak('tank', 'win', true);
  }
  endCelebration() {
    this.epoch++; this.phase = 'finished'; this.resumePhase = 'finished';
    this.resultHandled = true; this.playing = false; this.introPending = false;
    this.finalVoicePlayed = true; // Results cannot revive a skipped or cancelled line.
    this.stopMusic(); this.stopEffects(); this.stopVoice();
  }
  syncMusic() {
    if (!this.playing || !this.enabled || !this.buffers.music || this.context?.state !== 'running' || this.music) return;
    try {
      const source = this.context.createBufferSource(); source.buffer = this.buffers.music;
      source.loop = true; source.loopStart = 0; source.loopEnd = source.buffer.duration; source.connect(this.musicGain);
      this.musicStartedAt = this.context.currentTime;
      source.start(this.musicStartedAt, this.musicOffset % source.buffer.duration); this.music = source; this.updateDuck();
    } catch { this.status('unavailable'); }
  }
  stopMusic() {
    if (!this.music) return;
    this.musicOffset = (this.musicOffset + Math.max(0, this.context.currentTime - this.musicStartedAt)) % this.music.buffer.duration;
    try { this.music.stop(); } catch {}
    this.music.disconnect(); this.music = null;
  }
  stopEffects(name) {
    for (const [source, entry] of this.effects) {
      if (name && entry.name !== name) continue;
      source.onended = null; try { source.stop(); } catch {}
      source.disconnect(); entry.gain.disconnect(); entry.filter?.disconnect(); this.effects.delete(source);
    }
    if (!this.effects.size) this.effectDuckUntil = 0;
    if (!name && this.voiceGain) {
      this.voiceGain.gain.cancelScheduledValues(this.context.currentTime);
      this.voiceGain.gain.setValueAtTime(VOICE_LEVEL, this.context.currentTime);
    }
    this.updateDuck();
  }
  stopVoice() {
    const voice = this.currentVoice; this.currentVoice = null; this.voiceNextAt = 0;
    if (voice) { voice.source.onended = null; try { voice.source.stop(); } catch {} voice.source.disconnect(); voice.gain.disconnect(); }
    this.updateDuck();
  }
  choose(group, files) {
    const index = this.choices.get(group) || 0; this.choices.set(group, index + 1);
    return files[index % files.length];
  }
  play(name, options = {}) {
    if (name === 'music') { this.syncMusic(); return Boolean(this.music); }
    if (name === 'rise') return this.voice(options.character || 'mrM', 'effort');
    if (!this.enabled || this.context?.state !== 'running' || !(Object.hasOwn(EFFECTS, name) || EXTRA_CUES.has(name))) return false;
    const finalTail = ['celebrating', 'finished'].includes(this.phase) && ['ko', 'bell'].includes(name);
    const finalPower = this.phase === 'celebrating' && ['powerCharge', 'power'].includes(name);
    if (this.phase !== 'active' && !finalTail && !finalPower) return false;
    if (EXTRA_CUES.has(name)) return this.playExtra(name);
    const key = this.choose('effect:' + name, EFFECTS[name]), buffer = this.buffers[key];
    if (!buffer) return false; // Never queue a combat sound behind loading/resume.
    const started = this.startEffect(name, buffer, { level: EFFECT_LEVELS[name], rate: name === 'enemyHit' ? .90 : 1 });
    if (started) this.duckForEffect(['ko', 'uppercut', 'headbutt', 'elbow', 'body'].includes(name));
    return started;
  }
  startEffect(name, buffer, { level = 1, rate = 1, delay = 0, duration, charge = false } = {}) {
    if (!buffer) return false;
    const ac = this.context, source = ac.createBufferSource(), gain = ac.createGain();
    const entry = { name, gain, filter: null };
    const dispose = () => {
      this.effects.delete(source); source.disconnect(); gain.disconnect(); entry.filter?.disconnect();
    };
    try {
      const at = ac.currentTime + delay;
      source.buffer = buffer; source.playbackRate.value = rate;
      gain.gain.value = level;
      if (charge) {
        const filter = entry.filter = ac.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = .55;
        filter.frequency.setValueAtTime(280, at); filter.frequency.linearRampToValueAtTime(6500, at + .56);
        source.connect(filter); filter.connect(gain);
        gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(.12, at + .10);
        gain.gain.linearRampToValueAtTime(.44, at + .53); gain.gain.linearRampToValueAtTime(0, at + .62);
      } else source.connect(gain);
      if (duration) {
        const end = at + duration / rate;
        gain.gain.setValueAtTime(level, at);
        gain.gain.setValueAtTime(level, Math.max(at, end - .014)); gain.gain.linearRampToValueAtTime(0, end);
      }
      gain.connect(this.effectsGain); this.effects.set(source, entry); source.onended = dispose;
      if (duration) source.start(at, 0, duration); else source.start(at);
      return true;
    } catch {
      source.onended = null; try { source.stop(); } catch {} dispose(); this.status('unavailable'); return false;
    }
  }
  playExtra(name) {
    const t = this.context.currentTime;
    if (name === 'powerCharge') {
      this.stopEffects('powerCharge');
      try {
        if (!this.chargeNoise) {
          const ac = this.context, buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * .62), ac.sampleRate);
          const samples = buffer.getChannelData(0);
          for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * .62;
          this.chargeNoise = buffer;
        }
        const started = this.startEffect(name, this.chargeNoise, { charge: true });
        if (started) this.duckForEffect(false, .62);
        return started;
      } catch { this.status('unavailable'); return false; }
    }
    if (name === 'power') {
      this.stopEffects('powerCharge');
      // Sum of individual sample peak bounds stays below unity before the effects/master buses.
      const layers = [
        ['ko', { level: .62, rate: .84 }],
        ['punch-4', { level: .26, rate: .96, delay: .014 }],
        ['uppercut', { level: .16, rate: .78, delay: .04 }]
      ];
      const started = layers.map(([key, options]) => this.startEffect(name, this.buffers[key], options)).some(Boolean);
      if (started) this.duckForEffect(true, .88);
      return started;
    }
    if (name === 'count' && t - this.lastCountAt < .45) return false;
    const started = name === 'duck'
      ? this.startEffect(name, this.buffers.dodge, { level: .68, rate: 1.45 })
      : this.startEffect(name, this.buffers.block, { level: .32, rate: 1.25, duration: .075 });
    if (started && name === 'count') this.lastCountAt = t;
    if (started && name === 'duck') this.duckForEffect(false, .14);
    return started;
  }
  duckForEffect(powerful, hold = powerful ? .28 : .15) {
    const t = this.context.currentTime;
    this.effectDuckUntil = Math.max(this.effectDuckUntil, t + hold); this.updateDuck();
    const param = this.voiceGain.gain; param.cancelScheduledValues(t); param.setValueAtTime(VOICE_LEVEL, t);
    param.linearRampToValueAtTime(powerful ? .38 : .44, t + .008);
    param.setValueAtTime(powerful ? .38 : .44, t + .12); param.linearRampToValueAtTime(VOICE_LEVEL, t + .27);
  }
  maybeIntro() {
    if (this.introPending && this.phase === 'active' && this.playing && this.speak('mrM', 'intro')) this.introPending = false;
  }
  voice(character, cue) {
    const normalized = String(character).toLowerCase().replace(/[-_ ]/g, '');
    const actor = normalized === 'mrm' ? 'mrM' : normalized === 'tank' || normalized === 'bigtank' ? 'tank' : null;
    if (!actor) return false;
    return this.speak(actor, cue, ['celebrating', 'finished'].includes(this.phase) && ['win', 'lose'].includes(cue));
  }
  speak(actor, cue, final = false) {
    const files = VOICES[actor]?.[cue];
    if (!files || !this.enabled || this.context?.state !== 'running') return false;
    if (final ? !['celebrating', 'finished'].includes(this.phase) || this.finalVoicePlayed : this.phase !== 'active' || !this.playing) return false;
    const t = this.context.currentTime, cooldown = cue === 'taunt' ? 6 : cue === 'effort' ? 1.1 : cue === 'hurt' ? .85 : 2;
    const group = actor + ':' + cue;
    if (!final && (this.currentVoice || t < this.voiceNextAt || t - (this.voiceLast.get(group) ?? -100) < cooldown)) return false;
    const key = 'voices/' + this.choose('voice:' + group, files), buffer = this.buffers[key];
    if (!buffer) return false;
    try {
      if (final) this.stopVoice();
      const source = this.context.createBufferSource(), gain = this.context.createGain();
      source.buffer = buffer; gain.gain.value = 1; source.connect(gain); gain.connect(this.voiceGain);
      const entry = { source, gain, end: t + buffer.duration };
      this.currentVoice = entry; this.voiceNextAt = entry.end + .16; this.voiceLast.set(group, t);
      source.onended = () => {
        source.disconnect(); gain.disconnect();
        if (this.currentVoice === entry) { this.currentVoice = null; this.updateDuck(); }
      };
      source.start(); if (final) this.finalVoicePlayed = true; this.updateDuck();
      return true;
    } catch { this.status('unavailable'); return false; }
  }
  updateDuck() {
    if (!this.musicGain || !this.context) return;
    const t = this.context.currentTime, param = this.musicGain.gain;
    const voiceEnd = this.currentVoice?.end || 0, until = Math.max(voiceEnd, this.effectDuckUntil);
    const level = voiceEnd > t ? .085 : this.effectDuckUntil > t ? .13 : MUSIC_LEVEL;
    const current = Math.max(0, Math.min(MUSIC_LEVEL, param.value));
    param.cancelScheduledValues(t); param.setValueAtTime(current, t); param.linearRampToValueAtTime(level, t + .02);
    if (until > t) { param.setValueAtTime(level, Math.max(t + .02, until)); param.linearRampToValueAtTime(MUSIC_LEVEL, until + .22); }
  }
}
