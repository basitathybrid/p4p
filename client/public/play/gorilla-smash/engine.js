/** Gorilla Smash — deterministic, browser-local game simulation. */
export const FIGHTER_SCALE = 2;
export const ENEMY_SPEED_MULTIPLIER = 2;
export const ENEMY_COMBO_STRIKES = 3;
export const PLAYER_PUNCH_SPEED = 1.6;
export const POWER_CHARGE_MULTIPLIER = 2;
export const ARENA_BOUNDS = Object.freeze({ left: 285, right: 915, top: 560, bottom: 640 });
export const POWERS = Object.freeze([
  Object.freeze({ id: 'rage', name: 'Royal Rage', personality: 'THE WARLORD', temperament: 'Ferocious and proud', color: '#ff604d', duration: 9, description: 'Triple damage and crushing shockwaves.' }),
  Object.freeze({ id: 'thunder', name: 'Thunderstorm', personality: 'THE SHOWOFF', temperament: 'Cocky and playful', color: '#79ddff', duration: 8, description: 'Lightning chains between nearby enemies.' }),
  Object.freeze({ id: 'frost', name: 'Frost Nova', personality: 'THE ICE SAGE', temperament: 'Cold and calculating', color: '#c0faff', duration: 8, description: 'Freeze the crowd, then shatter their defenses.' }),
  Object.freeze({ id: 'meteor', name: 'Meteor Fists', personality: 'THE WILDFIRE', temperament: 'Reckless and explosive', color: '#ffab43', duration: 8, description: 'Explosive punches and falling meteors.' }),
  Object.freeze({ id: 'titan', name: 'Titan Guard', personality: 'THE GUARDIAN', temperament: 'Stoic and protective', color: '#ffe383', duration: 10, description: 'Stone armor absorbs hits and sends enemies flying.' }),
]);
export const POWER_SHOWS = Object.freeze(Object.fromEntries(Object.entries({
  rage: [
    { name: 'The King Awakens', tagline: 'MY THRONE. MY RULES.' },
    { name: "King's Challenge", tagline: 'BOW BEFORE THE KING.' },
    { name: 'Thronebreaker', tagline: 'FEEL THE FLOOR SHAKE.' },
  ],
  thunder: [
    { name: 'Split the Heavens', tagline: 'CATCH ME IF YOU CAN.' },
    { name: 'Storm Showoff', tagline: 'TRY TO KEEP UP.' },
    { name: 'Heaven Splitter', tagline: "LET'S LIGHT THIS UP." },
  ],
  frost: [
    { name: 'A Kingdom of Ice', tagline: 'BE STILL.' },
    { name: 'Cold Stare', tagline: 'I SAW YOUR NEXT MOVE.' },
    { name: 'Absolute Zero', tagline: 'NOT ANOTHER STEP.' },
  ],
  meteor: [
    { name: 'Bring Down the Sky', tagline: 'HERE COMES TROUBLE.' },
    { name: 'Hot Hands', tagline: 'TOO HOT TO HANDLE.' },
    { name: 'Skyfall', tagline: 'MAKE ROOM!' },
  ],
  titan: [
    { name: 'The Crown Will Not Fall', tagline: 'BEHIND ME.' },
    { name: 'Hold the Line', tagline: 'THIS GROUND IS MINE.' },
    { name: 'Golden Colossus', tagline: 'I WILL NOT FALL.' },
  ],
}).map(([power, shows]) => [power, Object.freeze(shows.map((show, variant) => Object.freeze({
  id: `${power}-${variant}`, variant, personality: POWERS.find(entry => entry.id === power).personality, ...show,
})))])));
export const WAVE_ATTACK_RATES = Object.freeze([1, 1.25, 1.55, 1.9, 2.35]);
export const WAVES = Object.freeze([
  Object.freeze({ name: 'Furry trouble', count: 6, reward: 5, spawnWindow: 20, liveCap: 2 }),
  Object.freeze({ name: 'Scarab siege', count: 12, reward: 5, spawnWindow: 27, liveCap: 3 }),
  Object.freeze({ name: 'The stone awakens', count: 18, reward: 10, spawnWindow: 35, liveCap: 5 }),
  Object.freeze({ name: 'Frostfang rises', count: 30, reward: 10, spawnWindow: 45, liveCap: 7 }),
  Object.freeze({ name: 'Long live the king', count: 54, reward: 20, spawnWindow: 64, liveCap: 10 }),
]);

const BOUNDS = ARENA_BOUNDS;
const SPECIES = {
  hyena: { hp: 64, speed: 112, damage: 6, radius: 32, margin: 150 },
  wolf: { hp: 86, speed: 101, damage: 8, radius: 38, margin: 165 },
  cat: { hp: 54, speed: 142, damage: 5, radius: 29, margin: 150 },
  boar: { hp: 115, speed: 82, damage: 10, radius: 43, margin: 170 },
  boss: { hp: 900, speed: 84, damage: 18, radius: 68, margin: 245 },
  scarab: { hp: 48, speed: 124, damage: 5, radius: 26, margin: 150 },
  golem: { hp: 460, speed: 54, damage: 2, radius: 83, margin: 370, giant: true, name: 'Obsidian Golem' },
  behemoth: { hp: 395, speed: 82, damage: 3, radius: 79, margin: 370, giant: true, name: 'Frostfang' },
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hypot = Math.hypot;
const remaining = (v, dt) => Math.max(0, v - dt);
const metric = (a, b) => hypot(a.x - b.x, (a.y - b.y) * 1.3);

export class GameEngine {
  constructor({ onEvent = () => {}, rng = Math.random, showRng = Math.random } = {}) {
    this.onEvent = onEvent;
    this.rng = rng;
    // Presentation randomness never consumes the combat/spawn random stream.
    // Bags survive run resets so restarting cannot repeat the same intro.
    this.showRng = showRng;
    this._showBags = Object.create(null);
    this._lastShows = Object.create(null);
    this._id = 0;
    this._resumeMode = 'playing';
    this.reset();
  }

  get state() { return this._state; }

  reset() {
    this._state = {
      mode: 'menu',
      player: {
        x: 600, y: 610, hp: 100, maxHp: 100, facing: 1, radius: 88,
        attackTimer: 0, dodgeTimer: 0, hurtTimer: 0, invulnerableTime: 0,
        rageMeter: 50, rageTime: 0, slamCooldown: 0, dodgeCooldown: 0,
        activePower: '', powerTime: 0, shield: 0,
        walkTime: 0, stridePhase: 0, stepSide: 1, footPlantTimer: 0,
        punchCooldown: 0, slamTimer: 0, moving: false,
        vx: 0, vy: 0, comboPunch: 0, lastMoveX: 1, lastMoveY: 0,
        dodgeX: 1, dodgeY: 0, timeSinceHit: 0,
        z: 0, verticalVelocity: 0, jumpCooldown: 0, landingTimer: 0,
        spinKickActive: false, spinKickTime: 0, spinKickDuration: .52,
        spinKickProgress: 0, spinKickFacing: 1, spinKickHits: new Set(),
        spinKickConnected: false,
        pendingSlam: false,
        slamActive: false, slamPhase: 'idle', slamTime: 0, slamDuration: 1.16,
        slamProgress: 0, slamFacing: 1, slamAerial: false, slamRage: false,
        slamBeats: 0, chestBeats: 0,
        punchPhase: 'idle', punchPhaseTime: 0, punchPhaseDuration: 0,
        punchHeavy: false, punchFacing: 1, punchRage: false,
      },
      enemies: [], pickups: [], waveIndex: 0, waveKills: 0,
      totalKills: 0, spawned: 0, points: 0, elapsed: 0, waveElapsed: 0,
      combo: 0, maxCombo: 0, comboTimer: 0, intermissionTime: 0,
      screenShake: 0, bossSpawned: false, totalEnemies: WAVES.reduce((n, wave) => n + wave.count, 0),
      cinematicTime: 0, cinematicDuration: 1.9, cinematicPower: '',
      cinematicVariant: 0, cinematicShow: null, activeShow: null,
      powerIndex: 0, activePower: '', powerPulseTime: 0,
    };
    this._nextSpawn = 0;
    this._spawnPlan = [];
    this._spawnBatch = 0;
    this._clearedWaves = new Set();
    this._id = 0;
    this._resumeMode = 'playing';
    this._powerDamageDepth = 0;
    return this._state;
  }

  start() {
    this.reset();
    this._state.mode = 'playing';
    this._startWave(0);
    return this._state;
  }

  pause() {
    if (this._state.mode !== 'playing' && this._state.mode !== 'intermission') return false;
    this._resumeMode = this._state.mode;
    this._state.mode = 'paused';
    this._emit('pause');
    return true;
  }

  resume() {
    if (this._state.mode !== 'paused') return false;
    this._state.mode = this._resumeMode;
    this._emit('resume');
    return true;
  }

  update(dt, input = {}) {
    if (!Number.isFinite(dt) || dt <= 0 || this._state.mode === 'paused' || this._state.mode === 'menu') return;
    // A delayed animation frame must not advance attacks or rewards off screen.
    let budget = Math.min(dt, 0.12);
    while (budget > 0.000001) {
      const step = Math.min(budget, 1 / 30);
      this._step(step, input);
      budget -= step;
    }
  }

  _step(dt, input) {
    const s = this._state;
    const p = s.player;
    // The close-up is a deterministic simulation phase. A paused tab cannot
    // consume it, and opponents cannot attack while the player is watching it.
    if (s.cinematicTime > 0 && (s.mode === 'playing' || s.mode === 'intermission')) {
      s.cinematicTime = remaining(s.cinematicTime, dt);
      if (s.cinematicTime === 0) this._activatePower();
      return;
    }
    s.screenShake = remaining(s.screenShake, dt * 25);
    for (const e of s.enemies) {
      if (e.phase === 'dead') {
        e.deadTimer = remaining(e.deadTimer, dt);
        if (e.z > 0) {
          e.z = Math.max(0, e.z + e.verticalVelocity * dt - 1300 * dt * dt);
          e.verticalVelocity -= 2600 * dt;
        }
      }
    }
    s.enemies = s.enemies.filter(e => e.phase !== 'dead' || e.deadTimer > 0);
    if (s.mode === 'won' || s.mode === 'lost') return;
    s.elapsed += dt;
    for (const name of ['attackTimer', 'dodgeTimer', 'hurtTimer', 'invulnerableTime', 'slamCooldown', 'dodgeCooldown', 'punchCooldown', 'jumpCooldown', 'landingTimer', 'footPlantTimer']) {
      p[name] = remaining(p[name], dt);
    }
    this._updatePower(dt);
    s.comboTimer = remaining(s.comboTimer, dt);
    if (!s.comboTimer) s.combo = 0;
    p.timeSinceHit += dt;
    p.moving = false;

    if (s.mode === 'intermission') {
      s.intermissionTime = remaining(s.intermissionTime, dt);
      if (input.jump) this.jump();
      this._movePlayer(dt, input);
      this._updateJump(dt);
      this._advanceSlam(dt);
      this._advancePunch(dt);
      this._pickups(dt);
      if (s.intermissionTime === 0) this._startWave(s.waveIndex + 1);
      return;
    }

    s.waveElapsed += dt;
    if (input.jump) this.jump();
    this._movePlayer(dt, input);
    this._updateJump(dt);
    this._advanceSlam(dt);
    this._advancePunch(dt);
    const autoTargetInReach = input.auto && s.enemies.some(e =>
      this._hittableEnemy(e) && metric(p, e) <= 324 && Math.abs(e.y - p.y) <= (e.type === 'boss' || e.giant ? 150 : 115)
    );
    if (input.attack || autoTargetInReach) this.punch();
    if (input.slam) this.slam();
    if (input.dodge) this.dodge();
    if (input.rage) this.rage();
    if (s.cinematicTime > 0) return;

    const wave = WAVES[s.waveIndex];
    this._spawnDueEnemies();
    for (const e of s.enemies) if (e.phase !== 'dead' && p.hp > 0) this._moveEnemy(e, dt);
    this._separateEnemies(dt);
    // Resolve lethal combat before collecting nearby healing. A banana on the
    // same frame must not revive a fighter whose health already reached zero.
    if (p.hp <= 0 && s.mode === 'playing') {
      p.hp = 0;
      this._cancelPunch();
      this._cancelSpinKick();
      this._cancelSlam();
      this._endPower();
      s.cinematicTime = 0;
      s.cinematicPower = '';
      s.cinematicShow = null;
      s.cinematicVariant = 0;
      for (const e of s.enemies) if (e.giantEmote) this._cancelGiantEmote(e);
      s.mode = 'lost';
      this._emit('defeat', { points: s.points, kills: s.totalKills, elapsed: s.elapsed });
      return;
    }
    this._pickups(dt);
    if (s.waveKills === wave.count && s.mode === 'playing') this._clearWave();
  }

  _movePlayer(dt, input) {
    const p = this._state.player;
    let ix = Number.isFinite(input.x) ? clamp(input.x, -1, 1) : 0;
    let iy = Number.isFinite(input.y) ? clamp(input.y, -1, 1) : 0;
    const length = hypot(ix, iy);
    if (length > 1) { ix /= length; iy /= length; }
    if (length > 0.08) {
      p.lastMoveX = ix / (hypot(ix, iy) || 1);
      p.lastMoveY = iy / (hypot(ix, iy) || 1);
      if (Math.abs(ix) > 0.08 && p.punchPhase === 'idle' && !p.spinKickActive && !p.slamActive) p.facing = Math.sign(ix);
    }
    if (p.slamActive) {
      p.vx = 0; p.vy = 0;
      p.facing = p.slamFacing;
    } else if (p.dodgeTimer > 0) {
      p.vx = p.dodgeX * 620;
      p.vy = p.dodgeY * 340;
    } else {
      const speed = p.rageTime > 0 ? 390 : 320;
      const strikeControl = p.punchPhase === 'windup' ? .14 : p.punchPhase === 'impact' ? .04 : p.punchPhase === 'recovery' ? .45 : 1;
      const control = p.pendingSlam ? .08 : p.slamTimer > .25 ? .08 : strikeControl;
      const acceleration = 1 - Math.exp(-dt * (p.z > 0 ? 14 : length > .08 && control === 1 ? 22 : 48));
      p.vx += (ix * speed * control - p.vx) * acceleration;
      p.vy += (iy * speed * .6 * control - p.vy) * acceleration;
      if (length < .08 && hypot(p.vx, p.vy) < 2) { p.vx = 0; p.vy = 0; }
    }
    const oldX = p.x, oldY = p.y;
    p.x = clamp(oldX + p.vx * dt, BOUNDS.left, BOUNDS.right);
    p.y = clamp(oldY + p.vy * dt, BOUNDS.top, BOUNDS.bottom);
    if (p.x === BOUNDS.left || p.x === BOUNDS.right) p.vx = 0;
    if (p.y === BOUNDS.top || p.y === BOUNDS.bottom) p.vy = 0;
    const distance = hypot(p.x - oldX, p.y - oldY);
    p.moving = distance > .03;
    if (p.moving && p.z === 0 && !p.dodgeTimer) {
      const lastStep = Math.floor(p.walkTime / Math.PI);
      p.walkTime += distance / 260 * Math.PI * 2;
      p.stridePhase = p.walkTime % (Math.PI * 2);
      const step = Math.floor(p.walkTime / Math.PI);
      if (step !== lastStep) {
        p.stepSide = step % 2 ? -1 : 1;
        p.footPlantTimer = .07;
        this._emit('footstep', { x: p.x, y: p.y, side: p.stepSide });
      }
    }
  }

  jump() {
    const s = this._state, p = s.player;
    if (!['playing', 'intermission'].includes(s.mode) || p.hp <= 0 || s.cinematicTime > 0 || p.z > 0 || p.jumpCooldown > 0 || p.dodgeTimer > 0 || p.pendingSlam || p.slamActive) return false;
    this._cancelPunch();
    p.z = 1;
    p.verticalVelocity = 570;
    p.jumpCooldown = .85;
    p.landingTimer = 0;
    p.spinKickActive = true;
    p.spinKickTime = p.spinKickProgress = 0;
    p.spinKickFacing = p.facing;
    p.spinKickHits.clear();
    p.spinKickConnected = false;
    this._emit('jump', { x: p.x, y: p.y, spinKick: true });
    this._emit('spinKickStart', { x: p.x, y: p.y, z: p.z, facing: p.spinKickFacing, duration: p.spinKickDuration, rage: p.rageTime > 0 });
    return true;
  }

  _updateJump(dt) {
    const p = this._state.player;
    if (p.z <= 0 && p.verticalVelocity <= 0) return;
    p.z += p.verticalVelocity * dt - 1100 * dt * dt;
    p.verticalVelocity -= 2200 * dt;
    this._advanceSpinKick(dt);
    if (p.z > 0) return;
    p.z = 0;
    p.verticalVelocity = 0;
    p.landingTimer = .24;
    p.footPlantTimer = .1;
    p.vx *= .35;
    p.vy *= .35;
    this._cancelSpinKick();
    this._state.screenShake = Math.max(this._state.screenShake, p.pendingSlam ? 16 : 5);
    this._emit('land', { x: p.x, y: p.y, slam: p.pendingSlam });
    if (p.pendingSlam) {
      p.pendingSlam = false;
      this._beginSlamSequence(true);
    }
  }

  _advanceSpinKick(dt) {
    const s = this._state, p = s.player;
    if (!p.spinKickActive) return;
    p.spinKickTime += dt;
    p.spinKickProgress = clamp(p.spinKickTime / p.spinKickDuration, 0, 1);
    if (p.z <= 0 || p.hp <= 0 || s.mode !== 'playing' || p.spinKickTime < .12 || p.spinKickTime > .4) return;
    const radius = p.rageTime > 0 ? 410 : 360;
    for (const e of s.enemies) {
      if (p.spinKickHits.has(e.id) || !this._hittableEnemy(e) || metric(p, e) > radius || Math.abs(p.y - e.y) > 135) continue;
      // Every victim can take only one kick per jump, even if the sweep crosses
      // them repeatedly or a delayed frame is split into smaller steps.
      p.spinKickHits.add(e.id);
      this._damageEnemy(e, 48 * this._playerDamageMultiplier(), 270 * this._playerKnockbackMultiplier(), true);
      if (!p.spinKickConnected) {
        p.spinKickConnected = true;
        s.combo++;
        s.maxCombo = Math.max(s.maxCombo, s.combo);
        s.comboTimer = 4.5;
        s.screenShake = Math.max(s.screenShake, p.rageTime > 0 ? 11 : 6);
        this._emit('spinKickImpact', { x: p.x, y: p.y, z: p.z, facing: p.spinKickFacing, radius, rage: p.rageTime > 0 });
      }
    }
  }

  _cancelSpinKick() {
    this._state.player.spinKickActive = false;
  }

  punch() {
    const s = this._state;
    const p = s.player;
    if (s.mode !== 'playing' || p.hp <= 0 || s.cinematicTime > 0 || p.spinKickActive || p.punchPhase !== 'idle' || p.punchCooldown > 0 || p.dodgeTimer > 0 || p.slamActive || p.pendingSlam) return false;
    const nearby = s.enemies.filter(e => this._hittableEnemy(e)).sort((a, b) => metric(p, a) - metric(p, b));
    const target = nearby[0];
    if (target && metric(p, target) < 420) p.facing = target.x >= p.x ? 1 : -1;
    p.comboPunch = (p.comboPunch % 3) + 1;
    p.punchHeavy = p.comboPunch === 3;
    p.punchRage = p.rageTime > 0;
    p.punchFacing = p.facing;
    const timing = this._punchTiming();
    p.attackTimer = timing.windup + timing.impact + timing.recovery;
    p.punchCooldown = p.attackTimer;
    p.punchPhase = 'windup';
    p.punchPhaseTime = p.punchPhaseDuration = timing.windup;
    this._emit('punch', { x: p.x, y: p.y, z: p.z, facing: p.facing, heavy: p.punchHeavy, rage: p.punchRage, airborne: p.z > 15 });
    return true;
  }

  _punchTiming() {
    const p = this._state.player;
    const base = p.punchRage ? { windup: .07, impact: .06, recovery: .1 } : p.punchHeavy ? { windup: .18, impact: .09, recovery: .23 } : { windup: .12, impact: .07, recovery: .16 };
    // The shorter Rage cycle also stays distinctly faster at a 30 Hz render rate.
    const speed = p.punchRage ? 1.8 : PLAYER_PUNCH_SPEED;
    return { windup: base.windup / speed, impact: base.impact / speed, recovery: base.recovery / speed };
  }

  _advancePunch(dt) {
    const p = this._state.player;
    let time = dt;
    while (p.punchPhase !== 'idle' && time > .000001) {
      const consumed = Math.min(time, p.punchPhaseTime);
      p.punchPhaseTime = remaining(p.punchPhaseTime, consumed);
      time -= consumed;
      if (p.punchPhaseTime > .000001) return;
      const timing = this._punchTiming();
      if (p.punchPhase === 'windup') {
        p.punchPhase = 'impact';
        p.punchPhaseTime = p.punchPhaseDuration = timing.impact;
        this._punchImpact();
      } else if (p.punchPhase === 'impact') {
        p.punchPhase = 'recovery';
        p.punchPhaseTime = p.punchPhaseDuration = timing.recovery;
      } else this._cancelPunch();
    }
  }

  _cancelPunch() {
    const p = this._state.player;
    p.punchPhase = 'idle';
    p.punchPhaseTime = p.punchPhaseDuration = p.attackTimer = 0;
  }

  _punchImpact() {
    const s = this._state, p = s.player;
    const heavy = p.punchHeavy, raging = p.punchRage;
    p.facing = p.punchFacing;
    this._emit('punchImpact', { x: p.x, y: p.y, z: p.z, facing: p.punchFacing, heavy, rage: raging, airborne: p.z > 15 });
    const nearby = s.enemies.filter(e => this._hittableEnemy(e)).sort((a, b) => metric(p, a) - metric(p, b));
    let hitCount = 0, firstTarget = null;
    const reach = ((heavy ? 186 : 169) + (raging ? 35 : 0)) * FIGHTER_SCALE;
    for (const e of nearby) {
      const dx = e.x - p.x;
      if (metric(p, e) > reach || Math.abs(e.y - p.y) > (e.type === 'boss' || e.giant ? 150 : 115) || dx * p.punchFacing < -75) continue;
      const damage = (heavy ? 36 : 29) * (raging ? 3 : this._playerDamageMultiplier()) * (p.z > 15 ? 1.2 : 1);
      this._damageEnemy(e, damage, (heavy ? 260 : 165) * (raging ? 1.3 : this._playerKnockbackMultiplier()), heavy);
      firstTarget ||= { x: e.x, y: e.y };
      if (++hitCount === (raging ? 6 : heavy ? 4 : 3)) break;
    }
    if (hitCount) {
      s.combo += 1;
      s.maxCombo = Math.max(s.maxCombo, s.combo);
      s.comboTimer = 4.5;
      s.screenShake = Math.max(s.screenShake, raging ? 9 : heavy ? 6 : 3);
      if (p.activePower === 'meteor' && firstTarget) this._powerBlast('meteor', firstTarget, 172, heavy ? 32 : 22, 'fist');
    }
  }

  slam() {
    const s = this._state, p = s.player;
    if (s.mode !== 'playing' || p.hp <= 0 || s.cinematicTime > 0 || p.slamCooldown > 0 || p.dodgeTimer > 0 || p.pendingSlam || p.slamActive) return false;
    p.slamCooldown = p.rageTime > 0 ? 2.6 : 6;
    this._cancelPunch();
    this._cancelSpinKick();
    if (p.z > 0) {
      p.pendingSlam = true;
      p.verticalVelocity = Math.min(p.verticalVelocity, -820);
      p.slamTimer = .6;
      this._emit('slamStart', { x: p.x, y: p.y, z: p.z, facing: p.facing, aerial: true });
    } else this._beginSlamSequence(false);
    return true;
  }

  _beginSlamSequence(aerial) {
    const p = this._state.player;
    p.slamActive = true;
    p.slamTime = p.slamProgress = p.slamBeats = p.chestBeats = 0;
    p.slamPhase = 'lift';
    p.slamTimer = p.slamDuration;
    p.slamFacing = p.facing;
    p.slamAerial = aerial;
    p.slamRage = p.rageTime > 0;
    p.vx = p.vy = 0;
    p.pendingSlam = false;
    // Cover the two planted strikes, then expose the chest-beat recovery.
    p.invulnerableTime = Math.max(p.invulnerableTime, .56);
    this._emit('slamStart', { x: p.x, y: p.y, z: 0, facing: p.slamFacing, aerial, duration: p.slamDuration });
  }

  _advanceSlam(dt) {
    const p = this._state.player;
    if (!p.slamActive) {
      if (!p.pendingSlam) p.slamTimer = 0;
      return;
    }
    if (p.hp <= 0) { this._cancelSlam(); return; }
    p.slamTime = Math.min(p.slamDuration, p.slamTime + dt);
    p.slamProgress = p.slamTime / p.slamDuration;
    p.slamTimer = Math.max(0, p.slamDuration - p.slamTime);
    p.facing = p.slamFacing;
    while (p.slamBeats < 2 && p.slamTime + .000001 >= [ .22, .40 ][p.slamBeats]) {
      p.slamBeats++;
      this._slamImpact(p.slamAerial, p.slamBeats);
    }
    while (p.chestBeats < 2 && p.slamTime + .000001 >= [ .61, .80 ][p.chestBeats]) {
      p.chestBeats++;
      this._emit('chestBeat', { x: p.x, y: p.y, facing: p.slamFacing, side: p.chestBeats === 1 ? 'left' : 'right', beat: p.chestBeats, rage: p.slamRage });
      this._state.screenShake = Math.max(this._state.screenShake, p.slamRage ? 6 : 3);
    }
    p.slamPhase = p.slamTime < .18 ? 'lift' : p.slamTime < .36 ? 'groundLeft' : p.slamTime < .56 ? 'groundRight' : p.slamTime < .75 ? 'chestLeft' : p.slamTime < .94 ? 'chestRight' : 'recovery';
    if (p.slamTime >= p.slamDuration) this._cancelSlam();
  }

  _cancelSlam() {
    const p = this._state.player;
    p.slamActive = p.pendingSlam = false;
    p.slamPhase = 'idle';
    p.slamTimer = 0;
  }

  _slamImpact(aerial, beat = 1) {
    const s = this._state, p = s.player;
    if (!['playing', 'intermission'].includes(s.mode) || p.hp <= 0) return;
    const raging = p.slamRage;
    const radius = (raging ? 440 : 320) + (aerial ? 40 : 0);
    const share = beat === 1 ? .56 : .44;
    s.screenShake = raging ? 20 : beat === 1 ? 13 : 16;
    this._emit('slam', { x: p.x, y: p.y, facing: p.slamFacing, radius, aerial, rage: raging, beat, side: beat === 1 ? 'left' : 'right' });
    // Finish the physical second beat if the first one cleared the wave.
    if (s.mode !== 'playing') return;
    let hits = 0;
    for (const e of s.enemies) {
      if (this._hittableEnemy(e, 30, true) && metric(p, e) < radius) {
        const powerBonus = raging ? 1 : this._playerDamageMultiplier();
        this._damageEnemy(e, (raging ? 180 : 72) * (aerial ? 1.25 : 1) * share * powerBonus, (beat === 1 ? 140 : 500) * this._playerKnockbackMultiplier(), true, 30, true);
        hits++;
      }
    }
    if (hits) {
      s.combo += hits;
      s.maxCombo = Math.max(s.maxCombo, s.combo);
      s.comboTimer = 4.5;
    }
  }

  dodge() {
    const s = this._state, p = s.player;
    if (s.mode !== 'playing' || p.hp <= 0 || s.cinematicTime > 0 || p.dodgeCooldown > 0 || p.pendingSlam || (p.slamActive && p.slamTime < .56) || p.z > 0 || ['windup', 'impact'].includes(p.punchPhase)) return false;
    this._cancelPunch();
    this._cancelSpinKick();
    this._cancelSlam();
    p.dodgeCooldown = 1.65;
    p.dodgeTimer = .25;
    p.invulnerableTime = Math.max(p.invulnerableTime, .4);
    p.dodgeX = p.lastMoveX;
    p.dodgeY = p.lastMoveY;
    if (hypot(p.dodgeX, p.dodgeY) < .001) p.dodgeX = p.facing;
    this._emit('dodge', { x: p.x, y: p.y, facing: p.facing });
    return true;
  }

  _nextPowerShow(power) {
    let bag = this._showBags[power];
    if (!bag?.length) {
      bag = POWER_SHOWS[power].map((_, index) => index);
      for (let i = bag.length - 1; i > 0; i--) {
        const sample = Number(this.showRng());
        const j = Math.floor(clamp(Number.isFinite(sample) ? sample : .5, 0, .999999999) * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag[0] === this._lastShows[power]) [bag[0], bag[1]] = [bag[1], bag[0]];
      this._showBags[power] = bag;
    }
    const variant = bag.shift();
    this._lastShows[power] = variant;
    return POWER_SHOWS[power][variant];
  }

  // Retained control name: R and the power button activate the next full charge.
  rage() {
    const s = this._state, p = s.player;
    if (s.mode !== 'playing' || p.hp <= 0 || s.cinematicTime > 0 || p.rageMeter < 100 || p.powerTime > 0 || p.rageTime > 0 || p.pendingSlam || p.slamActive) return false;
    const power = POWERS[s.powerIndex];
    const show = this._nextPowerShow(power.id);
    p.rageMeter = 0;
    s.cinematicPower = power.id;
    s.cinematicVariant = show.variant;
    s.cinematicShow = show;
    s.cinematicDuration = power.id === 'rage' ? 1.9 : 2.05;
    s.cinematicTime = s.cinematicDuration;
    s.powerIndex = (s.powerIndex + 1) % POWERS.length;
    this._cancelPunch();
    this._cancelSpinKick();
    p.dodgeTimer = 0;
    p.vx = p.vy = 0;
    const presentation = { variant: show.variant, showId: show.id, showName: show.name, tagline: show.tagline, personality: show.personality };
    this._emit('powerStart', { power: power.id, name: power.name, color: power.color, x: p.x, y: p.y, duration: s.cinematicDuration, ...presentation });
    if (power.id === 'rage') this._emit('rageStart', { x: p.x, y: p.y, duration: s.cinematicDuration, ...presentation });
    return true;
  }

  _activateRage() {
    // Older presentation fixtures call this helper directly.
    this._state.cinematicPower = 'rage';
    this._state.cinematicVariant = 0;
    this._state.cinematicShow = POWER_SHOWS.rage[0];
    this._activatePower();
  }

  _activatePower() {
    const s = this._state, p = s.player;
    const power = POWERS.find(entry => entry.id === s.cinematicPower);
    if (!power || s.mode !== 'playing' || p.hp <= 0) {
      s.cinematicPower = '';
      s.cinematicTime = 0;
      s.cinematicShow = null;
      s.cinematicVariant = 0;
      return;
    }
    const show = s.cinematicShow || POWER_SHOWS[power.id][s.cinematicVariant] || POWER_SHOWS[power.id][0];
    s.activeShow = show;
    s.activePower = p.activePower = power.id;
    p.powerTime = power.duration;
    p.rageTime = power.id === 'rage' ? power.duration : 0;
    s.cinematicPower = '';
    s.cinematicTime = 0;
    s.cinematicShow = null;
    s.powerPulseTime = power.id === 'thunder' ? .55 : power.id === 'meteor' ? .95 : 1.7;
    p.slamCooldown = p.punchCooldown = 0;
    p.hp = Math.min(p.maxHp, p.hp + (power.id === 'titan' ? 14 : 6));
    p.invulnerableTime = Math.max(p.invulnerableTime, 1);
    p.shield = power.id === 'titan' ? 45 : 0;
    s.screenShake = 23;
    this._emit('powerActivated', { power: power.id, name: power.name, x: p.x, y: p.y, duration: power.duration, radius: 480, variant: show.variant, showId: show.id, showName: show.name, tagline: show.tagline, personality: show.personality });
    if (power.id === 'rage') {
      this._emit('rage', { x: p.x, y: p.y, duration: power.duration, radius: 480 });
      this._powerBlast('rage', p, 480, 115, 'shockwave', 650);
    } else if (power.id === 'thunder') {
      this._chainLightning();
    } else if (power.id === 'frost') {
      this._powerBlast('frost', p, 520, 54, 'nova', 100);
      for (const e of s.enemies) {
        if (!this._hittableEnemy(e, 160, true) || metric(p, e) > 520) continue;
        e.freezeTime = 2.1;
        e.slowFactor = .52;
        this._cancelEnemyCombo(e);
        if (e.phase === 'airborne') { e.landingResolved = true; e.airKind = 'stunned'; }
      }
    } else if (power.id === 'meteor') {
      this._powerBlast('meteor', p, 460, 82, 'eruption', 400);
    } else this._powerBlast('titan', p, 400, 65, 'armor', 850);
  }

  _endPower() {
    const s = this._state, p = s.player, power = p.activePower;
    s.activePower = p.activePower = '';
    s.activeShow = null;
    p.powerTime = p.rageTime = p.shield = 0;
    s.powerPulseTime = 0;
    for (const e of s.enemies) { e.slowFactor = 1; e.freezeTime = 0; }
    if (power) this._emit('powerEnd', { power });
  }

  _updatePower(dt) {
    const s = this._state, p = s.player;
    if (!p.activePower) return;
    p.powerTime = remaining(p.powerTime, dt);
    p.rageTime = p.activePower === 'rage' ? p.powerTime : 0;
    if (p.powerTime === 0) { this._endPower(); return; }
    if (s.mode !== 'playing') return;
    s.powerPulseTime = remaining(s.powerPulseTime, dt);
    if (s.powerPulseTime > 0) return;
    if (p.activePower === 'thunder') {
      this._chainLightning();
      s.powerPulseTime = .72;
    } else if (p.activePower === 'meteor') {
      const target = s.enemies.filter(e => this._hittableEnemy(e, 160, true)).sort((a, b) => metric(p, a) - metric(p, b))[0];
      if (target) this._powerBlast('meteor', { x: target.x, y: target.y }, 185, 60, 'meteor', 320);
      s.powerPulseTime = 1.08;
    } else if (p.activePower === 'titan') {
      this._powerBlast('titan', p, 300, 24, 'pulse', 700);
      s.powerPulseTime = 1.7;
    } else s.powerPulseTime = 1;
  }

  _playerDamageMultiplier() {
    const p = this._state.player;
    return p.rageTime > 0 ? 3 : p.activePower === 'frost' ? 1.5 : p.activePower === 'meteor' ? 1.55 : p.activePower === 'titan' ? 1.35 : 1;
  }

  _playerKnockbackMultiplier() {
    return this._state.player.activePower === 'titan' ? 1.65 : 1;
  }

  _powerBlast(power, center, radius, damage, kind, knockback = 180) {
    const s = this._state;
    this._emit('powerPulse', { power, kind, x: center.x, y: center.y, targetX: center.x, targetY: center.y, radius });
    this._powerDamageDepth++;
    try {
      for (const e of s.enemies) {
        if (this._hittableEnemy(e, 160, true) && metric(center, e) < radius) this._damageEnemy(e, damage, knockback, true, 160, true);
      }
    } finally { this._powerDamageDepth--; }
  }

  _chainLightning() {
    const s = this._state, p = s.player;
    const targets = s.enemies.filter(e => this._hittableEnemy(e, 200, true) && metric(p, e) < 620).sort((a, b) => metric(p, a) - metric(p, b)).slice(0, 4);
    let origin = { x: p.x, y: p.y };
    this._powerDamageDepth++;
    try {
      for (const e of targets) {
        this._emit('powerPulse', { power: 'thunder', kind: 'chain', x: origin.x, y: origin.y, targetX: e.x, targetY: e.y, radius: 80 });
        this._damageEnemy(e, 42, 120, true, 200, true);
        origin = { x: e.x, y: e.y };
      }
    } finally { this._powerDamageDepth--; }
  }

  _canChargePower() {
    const s = this._state, p = s.player;
    return !p.activePower && p.rageTime <= 0 && s.cinematicTime <= 0 && this._powerDamageDepth === 0;
  }

  _chargePower(amount) {
    if (!this._canChargePower() || !Number.isFinite(amount) || amount <= 0) return;
    this._state.player.rageMeter = Math.min(100, this._state.player.rageMeter + amount * POWER_CHARGE_MULTIPLIER);
  }

  _hittableEnemy(e, verticalReach = 130, groundOnly = false) {
    if (e.hp <= 0 || ['dead', 'entering', 'dropWarning'].includes(e.phase)) return false;
    const z = e.z || 0;
    return groundOnly ? z <= verticalReach : Math.abs(z - this._state.player.z) <= verticalReach;
  }

  _damageEnemy(e, rawDamage, knockback, critical, verticalReach = 130, groundOnly = false) {
    if (!this._hittableEnemy(e, verticalReach, groundOnly) || !Number.isFinite(rawDamage) || rawDamage <= 0 || this._state.mode !== 'playing') return;
    const s = this._state;
    const p = s.player;
    const armor = e.phase === 'recovery' || e.freezeTime > 0 ? 1 : e.type === 'boss' ? .58 : e.type === 'golem' ? .72 : 1;
    const damage = Math.round(rawDamage * armor);
    e.hp = Math.max(0, e.hp - damage);
    e.hurtTimer = e.giant ? critical ? .16 : .10 : .24;
    if (e.giantEmote) {
      e.giantEmote.vocal = false;
      if (critical || e.hp <= 0) this._cancelGiantEmote(e);
    }
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const length = hypot(dx, dy) || 1;
    const resistance = e.type === 'boss' ? .12 : e.giant ? .16 : .75;
    e.knockX = (dx / length || p.facing) * knockback * resistance;
    e.knockY = dy / length * knockback * resistance * 0.6;
    if (e.phase === 'airborne') {
      // An interrupted aerial attack falls harmlessly; it must never land a
      // delayed hit after the player has already countered it.
      e.landingResolved = true;
      e.airKind = 'stunned';
      e.verticalVelocity = Math.min(0, e.verticalVelocity);
      this._cancelEnemyCombo(e);
    } else if (e.type !== 'boss' && (!e.giant || critical)) {
      this._cancelEnemyCombo(e);
      e.phase = 'recovery';
      e.phaseTimer = e.giant ? .20 : Math.max(e.phaseTimer, critical ? .55 : .32);
      e.phaseDuration = e.phaseTimer;
    }
    this._chargePower(e.type === 'boss' || e.giant ? 4.5 : 3);
    this._emit('hit', { x: e.x, y: e.y, z: e.z || 0, damage, enemyType: e.type, id: e.id, critical });
    if (e.hp > 0) return;
    e.phase = 'dead';
    e.deadTimer = 0.65;
    e.attackTimer = 0;
    this._cancelEnemyCombo(e);
    e.landingResolved = true;
    e.chargeResolved = true;
    e.chargeStart = e.chargeTarget = null;
    s.waveKills++;
    s.totalKills++;
    this._chargePower(e.giant ? 15 : 8);
    this._emit('enemyDeath', { x: e.x, y: e.y, enemyType: e.type, id: e.id, boss: e.type === 'boss', giant: e.giant });
    // Scheduled pickups reward moving through the arena without passive healing.
    if (s.totalKills % 8 === 0 || (p.hp < 30 && this.rng() < 0.12)) {
      s.pickups.push({ id: ++this._id, x: clamp(e.x, BOUNDS.left, BOUNDS.right), y: clamp(e.y, BOUNDS.top, BOUNDS.bottom - 10), type: 'banana', life: 15 });
    }
  }

  _beginGiantEmote(e, kind = null) {
    const s = this._state;
    if (!e.giant || e.hp <= 0 || !['chase', 'recovery'].includes(e.phase) || s.mode !== 'playing' || s.cinematicTime > 0 || e.freezeTime > 0) return false;
    const kinds = e.type === 'golem' ? ['roar', 'beckon', 'stomp'] : ['howl', 'sniff', 'snarl'];
    const variant = kind && kinds.includes(kind) ? kinds.indexOf(kind) : (e.tauntCount || 0) % kinds.length;
    kind = kinds[variant];
    const durations = e.type === 'golem' ? [2.2, 1.25, 1.4] : [2.1, 1.15, 1.3];
    const lines = e.type === 'golem' ? ['COME CLOSER!', 'THAT ALL YOU GOT?', 'STILL STANDING!'] : ['RAAAGH!', 'I CAN SMELL YOU.', 'RUN, LITTLE KING!'];
    const duration = durations[variant];
    e.giantIntroPending = false;
    e.tauntCount = (e.tauntCount || 0) + 1;
    e.tauntCooldown = 5.1 + (e.tauntCount * 1.17 % 2.6);
    const fullRoar = kind === 'roar' || kind === 'howl';
    e.giantEmote = { kind, variant, duration, time: 0, progress: 0, vocal: false, hasVoice: !['beckon', 'sniff'].includes(kind), roarStart: fullRoar ? .18 : .24, roarEnd: fullRoar ? .82 : .76, voiced: false, stomped: false, line: lines[variant] };
    e.phase = 'taunt';
    e.phaseTimer = e.phaseDuration = duration;
    e.attackTimer = 0;
    e.attackCooldown = Math.max(.35, e.attackCooldown);
    e.attackFacing = e.facing = s.player.x >= e.x ? 1 : -1;
    e.vx = e.vy = e.knockX = e.knockY = 0;
    e.moving = false;
    e.chargeResolved = true;
    e.chargeStart = e.chargeTarget = null;
    this._cancelEnemyCombo(e);
    this._emit('giantTaunt', { id: e.id, enemyType: e.type, kind, variant, duration, x: e.x, y: e.y, line: lines[variant] });
    return true;
  }

  _cancelGiantEmote(e, interrupted = true) {
    const emote = e.giantEmote;
    if (!emote) return;
    e.giantEmote = null;
    e.attackTimer = 0;
    e.chargeResolved = true;
    e.chargeStart = e.chargeTarget = null;
    if (e.phase === 'taunt') {
      e.phase = 'recovery';
      e.phaseTimer = e.phaseDuration = interrupted ? .18 : .24;
    }
    e.giantMoveTime = interrupted ? .35 : .7 + (e.tauntCount % 3) * .1;
    e.giantPaceDirection = e.tauntCount % 2 ? e.facing : -e.facing;
    e.tauntCooldown = Math.max(2.6, e.tauntCooldown || 0);
    this._emit('giantTauntEnd', { id: e.id, enemyType: e.type, kind: emote.kind, interrupted, x: e.x, y: e.y });
  }

  _advanceGiantEmote(e, dt) {
    const emote = e.giantEmote;
    if (!emote) { e.phase = 'chase'; return; }
    emote.time = Math.min(emote.duration, emote.time + dt);
    emote.progress = clamp(emote.time / emote.duration, 0, 1);
    emote.vocal = emote.hasVoice && emote.progress >= emote.roarStart && emote.progress <= emote.roarEnd && e.hurtTimer === 0 && e.freezeTime === 0;
    e.moving = false;
    if (emote.vocal && !emote.voiced) {
      emote.voiced = true;
      this._emit('giantRoar', { id: e.id, enemyType: e.type, kind: emote.kind, variant: emote.variant, duration: (emote.roarEnd - emote.progress) * emote.duration, x: e.x, y: e.y });
    }
    if (emote.kind === 'stomp' && emote.progress >= .45 && !emote.stomped) {
      emote.stomped = true;
      this._state.screenShake = Math.max(this._state.screenShake, 4);
      this._emit('giantStep', { id: e.id, enemyType: e.type, x: e.x, y: e.y, side: -e.facing, taunt: true });
    }
    if (emote.time >= emote.duration) this._cancelGiantEmote(e, false);
  }

  _advanceGiantStride(e, distance) {
    if (!(distance > .001)) return;
    const lastStep = Math.floor(e.walkTime / Math.PI);
    e.walkTime += distance / (e.type === 'golem' ? 240 : 200) * Math.PI * 2;
    const step = Math.floor(e.walkTime / Math.PI);
    if (step !== lastStep) this._emit('giantStep', { id: e.id, enemyType: e.type, x: e.x, y: e.y, side: step % 2 ? -1 : 1, taunt: false });
  }

  _paceGiant(e, dt) {
    e.giantMoveTime = remaining(e.giantMoveTime, dt);
    if (e.hurtTimer > 0) return;
    const edge = this._enemyEdge(e);
    if (e.x < edge + 8) e.giantPaceDirection = 1;
    else if (e.x > 1192 - edge) e.giantPaceDirection = -1;
    const oldX = e.x, oldY = e.y;
    e.vx = (e.giantPaceDirection || e.facing) * e.speed * (e.type === 'golem' ? .65 : .78);
    const targetY = 625 + Math.sin((this._state.elapsed + e.id) * (e.type === 'golem' ? 1.3 : 2.1)) * 12;
    e.vy = clamp((targetY - e.y) * 3, -26, 26);
    e.x += e.vx * dt; e.y += e.vy * dt;
    this._boundEnemy(e);
    const distance = hypot(e.x - oldX, e.y - oldY);
    e.moving = distance > .01;
    e.stanceOffset = (e.giantPaceDirection || e.facing) * .55;
    this._advanceGiantStride(e, distance);
  }

  _moveEnemy(e, dt) {
    const s = this._state, p = s.player;
    const physicsDt = dt;
    e.hurtTimer = remaining(e.hurtTimer, dt);
    e.freezeTime = remaining(e.freezeTime || 0, dt);
    e.slowFactor = p.activePower === 'frost' ? .52 : 1;
    if (e.freezeTime > 0) {
      if (e.giantEmote) this._cancelGiantEmote(e);
      e.vx = e.vy = 0; e.moving = false;
      if (e.phase === 'airborne') this._updateEnemyAir(e, physicsDt);
      return;
    }
    dt *= e.slowFactor;
    e.attackTimer = remaining(e.attackTimer, dt);
    e.attackCooldown = remaining(e.attackCooldown, dt);
    e.jumpCooldown = remaining(e.jumpCooldown, dt);
    e.phaseTimer = remaining(e.phaseTimer, dt);
    if (e.giant) e.tauntCooldown = remaining(e.tauntCooldown || 0, dt);
    e.vx = 0; e.vy = 0; e.moving = false;
    e.strikeLunge = 0;
    e.stanceOffset = (e.stanceOffset || 0) * Math.exp(-dt * 14);
    if (!['windup', 'attack', 'airborne', 'dropWarning', 'taunt'].includes(e.phase)) e.facing = p.x >= e.x ? 1 : -1;
    if (e.phase === 'dropWarning') {
      if (e.phaseTimer === 0) this._launchEnemy(e, true);
      return;
    }
    e.x += e.knockX * dt;
    e.y += e.knockY * dt;
    this._boundEnemy(e);
    e.knockX *= Math.exp(-dt * 13);
    e.knockY *= Math.exp(-dt * 13);
    if (e.phase === 'airborne') { this._updateEnemyAir(e, physicsDt); return; }
    const edge = this._enemyEdge(e);
    if (e.phase === 'entering' && e.phaseTimer === 0 && e.x >= edge && e.x <= 1200 - edge) {
      e.phase = 'chase';
      e.attackCooldown = Math.max(e.attackCooldown, .2);
      if (e.giant && e.giantIntroPending) { this._beginGiantEmote(e); return; }
    }
    if (e.phase === 'taunt') { this._advanceGiantEmote(e, dt); return; }
    if (e.phase === 'recovery') {
      if (e.phaseTimer === 0) e.phase = 'chase';
      else return;
    }
    if (e.phase === 'windup') {
      e.stanceOffset = (e.comboIndex % 2 ? -1 : 1) * (1 - e.phaseTimer / Math.max(.001, e.phaseDuration));
      if (e.phaseTimer === 0) this._enemyStrike(e);
      return;
    }
    if (e.phase === 'attack') {
      e.strikeLunge = Math.sin(Math.PI * clamp(1 - e.phaseTimer / Math.max(.001, e.phaseDuration), 0, 1));
      if (e.attackKind === 'charge') this._advanceEnemyCharge(e);
      if (e.phaseTimer === 0) {
        if (e.comboActive && e.comboIndex + 1 < e.comboLength) {
          e.comboIndex++;
          this._beginEnemyAttack(e, e.comboSequence[e.comboIndex], true);
        } else {
          this._cancelEnemyCombo(e);
          e.phase = 'recovery';
          // Baron exposes his armor after a full combo. This recovery keeps
          // the last wave's faster strikes answerable by one well-timed jump.
          e.phaseTimer = e.phaseDuration = this._enemyTiming(e, e.giant ? .5 : e.type === 'boss' ? .7 : e.type === 'scarab' ? .25 : .12, e.giant ? .22 : e.type === 'boss' ? .38 : .06);
          if (e.giant) {
            e.giantMoveTime = e.type === 'golem' ? .65 : .8;
            e.giantPaceDirection = e.attackOpportunities % 2 ? -e.facing : e.facing;
          }
        }
      }
      return;
    }
    const targetX = e.phase === 'entering' ? clamp(p.x, edge + 80, 1120 - edge) : p.x;
    const dx = targetX - e.x, dy = p.y - e.y;
    const distance = hypot(dx, dy * 1.3);
    const range = e.attackRange;
    if (e.giant && e.phase === 'chase') {
      if ((e.giantIntroPending || e.tauntCooldown === 0) && e.hurtTimer === 0 && this._beginGiantEmote(e)) return;
      if (e.giantMoveTime > 0) { this._paceGiant(e, dt); return; }
    }
    if (e.phase !== 'entering' && e.hurtTimer === 0 && e.attackCooldown === 0) {
      const leap = !e.giant && e.type !== 'scarab' && s.waveIndex > 0 && e.jumpCooldown === 0 && distance > range + 60 && distance < 490;
      if (leap) { this._beginEnemyAttack(e, 'leap'); return; }
      const kickReach = e.type === 'behemoth' ? range + 140 : e.type === 'scarab' || e.type === 'golem' ? range : range + 58;
      if (distance < kickReach && Math.abs(dy) < (e.type === 'boss' || e.giant ? 155 : 120)) {
        const kind = e.type === 'golem' ? 'quake' : e.type === 'behemoth' ? 'charge' : e.type === 'scarab' ? 'bite' : distance > range || (e.attackOpportunities + e.id) % 3 === 1 ? 'kick' : 'punch';
        this._beginEnemyAttack(e, kind);
        return;
      }
    }
    if (e.phase === 'entering' || distance > range * .88 || Math.abs(dy) > 105) {
      const norm = hypot(dx, dy) || 1;
      const stride = e.speed * (e.phase === 'entering' ? 1.4 : 1);
      e.vx = dx / norm * stride;
      e.vy = dy / norm * stride * .7;
      // Never overshoot the destination when a fast enemy is almost in range.
      const step = Math.min(1, hypot(dx, dy) / Math.max(.001, hypot(e.vx, e.vy) * dt));
      const oldX = e.x, oldY = e.y;
      e.x += e.vx * dt * step; e.y += e.vy * dt * step;
      this._boundEnemy(e);
      e.moving = true;
      if (e.giant) this._advanceGiantStride(e, hypot(e.x - oldX, e.y - oldY));
      else e.walkTime += hypot(e.vx, e.vy) * dt / (e.type === 'scarab' ? 120 : e.type === 'cat' ? 170 : 220) * Math.PI * 2;
    } else if (e.attackCooldown > .12 && e.hurtTimer === 0) {
      // Short, grounded lateral steps keep waiting fighters alive without
      // changing the doubled pursuit speed or making them slide through a hit.
      const side = Math.floor(s.elapsed / .7 + e.id) % 2 ? 1 : -1;
      const stepY = side * Math.min(68, e.speed * .24) * dt;
      const beforeY = e.y;
      e.y += stepY;
      this._boundEnemy(e);
      e.vy = (e.y - beforeY) / dt;
      e.moving = Math.abs(e.vy) > .1;
      e.stanceOffset = side * .45;
      if (e.giant) this._advanceGiantStride(e, Math.abs(e.y - beforeY));
      else e.walkTime += Math.abs(e.y - beforeY) / 140 * Math.PI * 2;
    }
  }

  _beginEnemyAttack(e, kind, followup = false) {
    const p = this._state.player;
    if (e.hp <= 0 || e.phase === 'dead' || e.phase === 'taunt' || e.giantEmote || this._state.mode !== 'playing' || this._state.cinematicTime > 0) return;
    if (!followup) {
      e.comboIndex = 0;
      e.comboLength = ['leap', 'bite', 'quake', 'charge'].includes(kind) ? 1 : ENEMY_COMBO_STRIKES;
      e.comboActive = e.comboLength > 1;
      e.comboSequence = kind === 'kick' ? ['kick', 'punch', 'kick'] : ['punch', 'punch', 'kick'];
      e.attackOpportunities++;
    }
    e.attackKind = kind;
    e.attackCount++;
    e.phase = 'windup';
    e.phaseTimer = e.phaseDuration = followup ? this._enemyTiming(e, e.type === 'boss' ? .24 : .18, e.type === 'boss' ? .11 : .08) : kind === 'leap' ? this._enemyTiming(e, .44, .22) : e.windupTime * (kind === 'kick' ? 1.16 : 1);
    const edge = this._enemyEdge(e);
    e.attackTarget = { x: clamp(p.x, edge, 1200 - edge), y: clamp(p.y, e.giant ? 610 : e.type === 'boss' ? 580 : 440, 640) };
    e.attackFacing = e.facing = p.x >= e.x ? 1 : -1;
    e.currentAttackRange = e.attackRange + (kind === 'kick' ? 58 : kind === 'charge' ? 140 : 0);
    this._emit('enemyWindup', {
      id: e.id, x: e.x, y: e.y, targetX: e.attackTarget.x, targetY: e.attackTarget.y,
      boss: e.type === 'boss', giant: e.giant, enemyType: e.type, attackKind: kind, duration: e.phaseDuration,
      radius: kind === 'leap' ? e.landingRadius : e.telegraphRadius,
      comboIndex: e.comboIndex, comboLength: e.comboLength,
    });
  }

  _cancelEnemyCombo(e) {
    e.comboActive = false;
    e.strikeLunge = 0;
  }

  _enemyTiming(e, duration, floor = .06) {
    return Math.max(floor, duration / (e.attackRate || WAVE_ATTACK_RATES[this._state.waveIndex]));
  }

  _enemyEdge(e) { return SPECIES[e.type].margin; }

  _boundEnemy(e) {
    const edge = this._enemyEdge(e);
    e.x = clamp(e.x, e.phase === 'entering' ? -180 : edge, e.phase === 'entering' ? 1380 : 1200 - edge);
    e.y = clamp(e.y, e.giant ? 610 : e.type === 'boss' ? 580 : 440, 640);
  }

  _enemyStrike(e) {
    if (e.phase === 'dead' || e.phase === 'taunt' || e.giantEmote || e.hp <= 0 || this._state.mode !== 'playing' || this._state.cinematicTime > 0) return;
    if (e.attackKind === 'leap') { this._launchEnemy(e, false); return; }
    const s = this._state, p = s.player;
    const boss = e.type === 'boss', kind = e.attackKind || 'punch';
    e.phase = 'attack';
    e.phaseTimer = e.phaseDuration = this._enemyTiming(e, kind === 'charge' ? .42 : kind === 'quake' ? .3 : e.type === 'scarab' ? .24 : boss ? .12 : .10, e.giant ? .17 : .06);
    e.attackTimer = e.phaseDuration + .08;
    // Follow-ups share the first strike's cooldown. Three blows fill the same
    // attack opportunity instead of delaying every next combo by three timers.
    if (!e.comboActive || e.comboIndex === 0) e.attackCooldown = this._enemyTiming(e, e.type === 'golem' ? 2.1 : e.type === 'behemoth' ? 1.65 : boss ? 1.18 : .78 + this.rng() * .22, e.giant ? .48 : .3);
    const target = e.attackTarget || p;
    if (kind === 'charge') {
      const edge = this._enemyEdge(e);
      e.chargeStart = { x: e.x, y: e.y };
      const destination = clamp(target.x - e.attackFacing * 175, edge, 1200 - edge);
      e.chargeTarget = { x: (destination - e.x) * e.attackFacing > 0 ? destination : e.x, y: clamp(target.y, 610, 640) };
      e.chargeResolved = false;
    } else if (e.type !== 'scarab' && kind !== 'quake') {
      const forward = (target.x - e.x) * e.attackFacing;
      const lunge = Math.min(kind === 'kick' ? 18 : 12, Math.max(0, forward - e.radius));
      e.x += e.attackFacing * lunge;
      e.y += clamp(target.y - e.y, -5, 5);
      this._boundEnemy(e);
      e.strikeLunge = 1;
    }
    this._emit('enemyAttack', { id: e.id, x: e.x, y: e.y, targetX: target.x, targetY: target.y, boss, giant: e.giant, enemyType: e.type, attackKind: kind, radius: e.telegraphRadius, comboIndex: e.comboIndex, comboLength: e.comboLength });
    if (kind === 'charge') return;
    const reach = e.currentAttackRange || e.attackRange;
    const inRange = boss || kind === 'quake' ? metric(p, target) < e.telegraphRadius : metric(p, e) < reach + 35 && Math.abs(p.y - e.y) < 135 && (p.x - e.x) * e.attackFacing >= -e.radius * .5;
    this._hitPlayer(e, e.damage * (kind === 'kick' ? 1.18 : 1), inRange, kind);
  }

  _advanceEnemyCharge(e) {
    if (!e.chargeStart || !e.chargeTarget) return;
    const progress = clamp(1 - e.phaseTimer / Math.max(.001, e.phaseDuration), 0, 1);
    const eased = 1 - (1 - progress) ** 2;
    e.x = e.chargeStart.x + (e.chargeTarget.x - e.chargeStart.x) * eased;
    e.y = e.chargeStart.y + (e.chargeTarget.y - e.chargeStart.y) * eased;
    e.moving = progress < .95;
    this._boundEnemy(e);
    if (progress >= .6 && !e.chargeResolved) {
      e.chargeResolved = true;
      const p = this._state.player;
      this._hitPlayer(e, e.damage * 1.15, metric(p, e) < 280 && (p.x - e.x) * e.attackFacing > -90, 'charge');
      this._emit('giantImpact', { id: e.id, enemyType: e.type, attackKind: 'charge', x: e.x, y: e.y, radius: 280 });
    }
  }

  _launchEnemy(e, drop) {
    if (e.phase === 'dead' || e.hp <= 0 || e.giant) return;
    this._cancelEnemyCombo(e);
    const target = e.attackTarget || { x: e.x, y: e.y };
    const edge = this._enemyEdge(e);
    e.attackTarget = { x: clamp(target.x, edge, 1200 - edge), y: clamp(target.y, e.type === 'boss' ? 580 : 440, 640) };
    e.airStart = { x: e.x, y: e.y };
    e.airKind = drop ? 'drop' : 'leap';
    e.attackKind = e.airKind;
    e.phase = 'airborne';
    e.z = drop ? 640 : 1;
    e.verticalVelocity = drop ? -380 : 900;
    e.airTime = 0;
    e.airDuration = (e.verticalVelocity + Math.sqrt(e.verticalVelocity ** 2 + 5200 * e.z)) / 2600;
    e.phaseTimer = e.phaseDuration = e.airDuration;
    e.landingResolved = false;
    e.knockX = e.knockY = 0;
    e.jumpCooldown = this._enemyTiming(e, 3.1 + this.rng() * 1.6, 1.4);
    this._emit('enemyLeap', { id: e.id, x: e.x, y: e.y, targetX: e.attackTarget.x, targetY: e.attackTarget.y, boss: e.type === 'boss', attackKind: e.attackKind, duration: e.airDuration, radius: e.landingRadius });
  }

  _updateEnemyAir(e, dt) {
    e.airTime += dt;
    if (e.airKind === 'leap') {
      const progress = clamp(e.airTime / e.airDuration, 0, 1);
      e.x = e.airStart.x + (e.attackTarget.x - e.airStart.x) * progress;
      e.y = e.airStart.y + (e.attackTarget.y - e.airStart.y) * progress;
    }
    e.z += e.verticalVelocity * dt - 1300 * dt * dt;
    e.verticalVelocity -= 2600 * dt;
    if (e.z > 0) return;
    e.z = 0; e.verticalVelocity = 0;
    this._boundEnemy(e);
    const interrupted = e.landingResolved || e.airKind === 'stunned';
    e.landingResolved = true;
    e.phase = 'recovery';
    e.phaseTimer = e.phaseDuration = this._enemyTiming(e, e.type === 'boss' ? .7 : .42, .2);
    e.attackTimer = .34;
    e.attackCooldown = this._enemyTiming(e, .65, .28);
    this._emit('enemyLand', { id: e.id, x: e.x, y: e.y, radius: e.landingRadius, boss: e.type === 'boss', attackKind: e.attackKind, interrupted });
    if (!interrupted) this._hitPlayer(e, e.damage + (e.type === 'boss' ? 4 : 5), metric(this._state.player, e) < e.landingRadius, e.attackKind);
    e.airKind = '';
  }

  _hitPlayer(e, rawDamage, inRange, kind) {
    const s = this._state, p = s.player;
    if (!inRange || !Number.isFinite(rawDamage) || rawDamage <= 0 || e.hp <= 0 || e.phase === 'dead' || e.phase === 'taunt' || e.giantEmote || p.hp <= 0 || p.invulnerableTime > 0 || p.z > 24 || s.cinematicTime > 0 || s.mode !== 'playing') return false;
    const boss = e.type === 'boss' || e.giant;
    const cappedDamage = e.giant ? Math.min(rawDamage, e.type === 'golem' ? 2 : 3) : rawDamage;
    const incoming = cappedDamage * (p.rageTime > 0 ? .4 : 1);
    const absorbed = p.activePower === 'titan' ? Math.min(p.shield, incoming) : 0;
    p.shield = Math.max(0, p.shield - absorbed);
    const damage = incoming - absorbed;
    p.hp = Math.max(0, p.hp - damage);
    p.timeSinceHit = 0;
    p.hurtTimer = .3;
    this._cancelSpinKick();
    p.invulnerableTime = boss ? .7 : .46;
    const shove = e.giant ? 18 : boss ? 40 : kind === 'kick' || kind === 'drop' || kind === 'leap' ? 24 : 16;
    p.x = clamp(p.x + (p.x >= e.x ? shove : -shove), BOUNDS.left, BOUNDS.right);
    this._chargePower(5);
    s.screenShake = Math.max(s.screenShake, boss ? 8 : kind === 'drop' || kind === 'leap' ? 7 : 4);
    this._emit('playerHit', { x: p.x, y: p.y, damage, absorbed, attackKind: kind, enemyType: e.type });
    if (absorbed > 0) this._emit('powerPulse', { power: 'titan', kind: 'shield', x: p.x, y: p.y, targetX: e.x, targetY: e.y, radius: 200 });
    return true;
  }

  _separateEnemies(dt) {
    const p = this._state.player;
    const alive = this._state.enemies.filter(e => !['dead', 'entering', 'dropWarning', 'airborne'].includes(e.phase) && !(e.z > 0));
    // Ground footprints grow with the artwork. The gorilla carries more weight,
    // and planted strikes cannot be dragged through the surrounding crowd.
    const separate = (a, b, aShare) => {
      let dx = b.x - a.x, dy = (b.y - a.y) * 1.8;
      let distance = hypot(dx, dy);
      if (distance >= a.radius + b.radius) return;
      if (distance < .01) { dx = (b.id % 2 ? 1 : -1); dy = .15; distance = hypot(dx, dy); }
      const push = (a.radius + b.radius - distance) * Math.min(.75, dt * 20);
      const nx = dx / distance, ny = dy / distance / 1.8;
      if (a === p) {
        const edge = this._enemyEdge(b);
        if ((b.x <= edge + 1 && nx < 0) || (b.x >= 1199 - edge && nx > 0)) aShare = 1;
      }
      a.x -= nx * push * aShare; a.y -= ny * push * aShare;
      b.x += nx * push * (1 - aShare); b.y += ny * push * (1 - aShare);
    };
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < alive.length; i++) {
        for (let j = i + 1; j < alive.length; j++) separate(alive[i], alive[j], .5);
        if (p.z < 20 && !p.dodgeTimer) separate(p, alive[i], p.punchPhase === 'idle' && !p.slamTimer ? .2 : 0);
        this._boundEnemy(alive[i]);
      }
      p.x = clamp(p.x, BOUNDS.left, BOUNDS.right);
      p.y = clamp(p.y, BOUNDS.top, BOUNDS.bottom);
    }
  }

  _pickups(dt) {
    const s = this._state;
    const p = s.player;
    for (const item of s.pickups) {
      item.life -= dt;
      const d = metric(p, item);
      if (d < 155 && d > 38) {
        const dx = p.x - item.x;
        const dy = p.y - item.y;
        const distance = hypot(dx, dy) || 1;
        item.x += dx / distance * dt * 250;
        item.y += dy / distance * dt * 250;
      }
      if (d <= 40 && p.z < 18) {
        const heal = Math.min(p.maxHp - p.hp, 14);
        p.hp += heal;
        this._chargePower(7);
        item.life = 0;
        this._emit('pickup', { x: item.x, y: item.y, heal });
      }
    }
    s.pickups = s.pickups.filter(item => item.life > 0);
  }

  _startWave(index) {
    const s = this._state;
    s.mode = 'playing';
    s.waveIndex = index;
    s.waveKills = 0;
    s.spawned = 0;
    s.waveElapsed = 0;
    s.intermissionTime = 0;
    this._spawnBatch = 0;
    this._spawnPlan = this._buildSpawnPlan(index);
    this._nextSpawn = 0;
    this._emit('waveStart', { index, wave: index + 1, name: WAVES[index].name, count: WAVES[index].count, reward: WAVES[index].reward });
  }

  _buildSpawnPlan(index) {
    const wave = WAVES[index], final = index === WAVES.length - 1;
    const regularCount = wave.count - (final ? 1 : 0);
    const batches = [];
    for (let assigned = 0; assigned < regularCount;) {
      const progress = assigned / regularCount;
      const size = progress >= .7 && index >= 2 ? 3 : progress >= .35 ? 2 : 1;
      const count = Math.min(size, regularCount - assigned);
      batches.push({ at: 0, remaining: count, count, boss: false });
      assigned += count;
    }
    const gaps = batches.slice(1).map((_, i) => 1.55 - .9 * i / Math.max(1, batches.length - 2));
    const weight = gaps.reduce((sum, gap) => sum + gap, 0);
    const span = wave.spawnWindow - (final ? 6 : 0);
    let at = 0;
    for (let i = 1; i < batches.length; i++) {
      at += gaps[i - 1] / weight * span;
      batches[i].at = at;
    }
    if (final) batches.push({ at: wave.spawnWindow, remaining: 1, count: 1, boss: true });
    return batches;
  }

  _spawnDueEnemies() {
    const s = this._state, wave = WAVES[s.waveIndex];
    let alive = s.enemies.filter(e => e.phase !== 'dead').length;
    const progress = clamp(s.waveElapsed / (wave.spawnWindow * .6), 0, 1);
    const cap = Math.min(wave.liveCap, 1 + Math.floor(progress * (wave.liveCap - 1)));
    while (this._spawnBatch < this._spawnPlan.length) {
      const batch = this._spawnPlan[this._spawnBatch];
      this._nextSpawn = batch.at;
      const giant = this._scheduledGiantType(s.waveIndex, s.spawned);
      if (s.waveElapsed + .00001 < batch.at || alive >= cap || (batch.boss && alive > 0) || (giant && alive > 2)) break;
      this._spawnEnemy(batch.boss);
      batch.remaining--;
      alive++;
      if (batch.remaining === 0) this._spawnBatch++;
    }
    this._nextSpawn = this._spawnPlan[this._spawnBatch]?.at ?? Infinity;
  }

  _scheduledGiantType(waveIndex, slot) {
    if ((waveIndex === 2 && slot === 10) || (waveIndex === 4 && slot === 17)) return 'golem';
    if ((waveIndex === 3 && slot === 15) || (waveIndex === 4 && slot === 36)) return 'behemoth';
    return '';
  }

  _spawnEnemy(boss = false, forcedType = null) {
    const s = this._state;
    if (forcedType && !SPECIES[forcedType]) return null;
    boss = boss || forcedType === 'boss';
    if (s.spawned >= WAVES[s.waveIndex].count || (boss && s.bossSpawned)) return null;
    const lineup = s.waveIndex === 0 ? ['hyena', 'cat', 'hyena', 'wolf'] : ['hyena', 'cat', 'wolf', 'boar', 'hyena', 'wolf'];
    // Giants, bugs and sky attackers occupy the same 120 campaign slots.
    const scheduledGiant = !boss && !forcedType ? this._scheduledGiantType(s.waveIndex, s.spawned) : '';
    const scarab = !boss && !scheduledGiant && s.waveIndex > 0 && s.spawned % 4 === 1;
    const type = forcedType || (boss ? 'boss' : scheduledGiant || (scarab ? 'scarab' : lineup[(s.spawned + s.waveIndex) % lineup.length]));
    const spec = SPECIES[type];
    const giant = !!spec.giant;
    const drop = !forcedType && !boss && !giant && type !== 'scarab' && s.waveIndex > 0 && s.spawned % 3 === 2;
    const attackRate = WAVE_ATTACK_RATES[s.waveIndex];
    const side = s.spawned % 2 === 0 ? -1 : 1;
    const e = {
      id: ++this._id, type, giant, name: spec.name || (boss ? 'Baron Bristle' : ''), x: side < 0 ? -120 : 1320,
      y: giant ? 625 : boss ? 610 : 460 + this.rng() * 170,
      hp: spec.hp, maxHp: spec.hp, speed: ENEMY_SPEED_MULTIPLIER * spec.speed * (.88 + s.waveIndex * .1 + s.spawned / WAVES[s.waveIndex].count * .12), damage: spec.damage * (giant ? 1 : 1.25), radius: spec.radius * FIGHTER_SCALE,
      facing: -side, attackTimer: 0, hurtTimer: 0, deadTimer: 0,
      phase: 'entering', phaseTimer: .45, phaseDuration: .45, attackCooldown: (.35 + this.rng() * .45) / attackRate,
      attackRate, windupTime: Math.max(giant || boss ? .32 : .14, (type === 'golem' ? .92 : type === 'behemoth' ? .78 : boss ? .62 : type === 'cat' ? .26 : type === 'scarab' ? .22 : .34) / attackRate),
      attackRange: type === 'golem' ? 360 : type === 'behemoth' ? 250 : (boss ? 165 : type === 'scarab' ? 78 : 87) * FIGHTER_SCALE,
      attackFacing: -side, telegraphRadius: type === 'golem' ? 245 : type === 'behemoth' ? 280 : boss ? 300 : 116, attackTarget: null,
      attackKind: type === 'golem' ? 'quake' : type === 'behemoth' ? 'charge' : type === 'scarab' ? 'bite' : 'punch', attackCount: 0, currentAttackRange: 0,
      comboActive: false, comboIndex: 0, comboLength: 1, comboSequence: [],
      attackOpportunities: 0, strikeLunge: 0, stanceOffset: 0,
      jumpCooldown: giant ? 999 : (boss ? 3.2 : .45 + this.rng() * .8) / attackRate,
      z: 0, verticalVelocity: 0, airKind: '', airTime: 0, airDuration: 0,
      airStart: null, landingResolved: false, landingRadius: boss ? 205 : 142,
      walkTime: this.rng() * Math.PI * 2, moving: true,
      vx: 0, vy: 0, knockX: 0, knockY: 0,
      freezeTime: 0, slowFactor: 1, chargeStart: null, chargeTarget: null, chargeResolved: true,
      giantEmote: null, giantIntroPending: giant, tauntCount: 0, tauntCooldown: 5.5,
      giantMoveTime: 0, giantPaceDirection: -side,
    };
    if (drop) {
      e.x = clamp(s.player.x + (this.rng() - .5) * 210, spec.margin, 1200 - spec.margin);
      e.y = clamp(s.player.y + (this.rng() - .5) * 70, 440, 640);
      e.phase = 'dropWarning';
      e.phaseTimer = e.phaseDuration = Math.max(.48, .78 / Math.sqrt(attackRate));
      e.attackKind = 'drop';
      e.facing = e.attackFacing = s.player.x >= e.x ? 1 : -1;
      e.z = 640;
      e.attackTarget = { x: e.x, y: e.y };
      e.moving = false;
    }
    s.enemies.push(e);
    s.spawned++;
    if (boss) s.bossSpawned = true;
    this._emit('enemySpawn', { id: e.id, enemyType: type, x: e.x, y: e.y, boss, giant, airborne: drop });
    if (drop) this._emit('enemyWindup', { id: e.id, x: e.x, y: e.y, targetX: e.x, targetY: e.y, boss: false, attackKind: 'drop', duration: e.phaseDuration, radius: e.landingRadius });
    if (boss) this._emit('bossSpawn', { name: 'Baron Bristle', maxHp: e.maxHp });
    if (giant) this._emit('giantSpawn', { id: e.id, enemyType: type, name: e.name, maxHp: e.maxHp });
    return e;
  }

  _clearWave() {
    const s = this._state;
    if (s.mode !== 'playing' || this._clearedWaves.has(s.waveIndex)) return;
    const wave = WAVES[s.waveIndex];
    if (s.waveKills !== wave.count || s.spawned !== wave.count) return;
    this._clearedWaves.add(s.waveIndex);
    s.points = Math.min(50, s.points + wave.reward);
    this._emit('waveClear', { index: s.waveIndex, wave: s.waveIndex + 1, reward: wave.reward, points: s.points, kills: s.totalKills });
    if (s.waveIndex === WAVES.length - 1) {
      s.mode = 'won';
      this._cancelPunch();
      this._cancelSpinKick();
      this._cancelSlam();
      this._endPower();
      s.cinematicTime = 0;
      s.cinematicPower = '';
      s.cinematicShow = null;
      s.cinematicVariant = 0;
      for (const e of s.enemies) if (e.giantEmote) this._cancelGiantEmote(e);
      this._emit('victory', { points: s.points, kills: s.totalKills, elapsed: s.elapsed, maxCombo: s.maxCombo });
      return;
    }
    s.mode = 'intermission';
    s.intermissionTime = 3.6;
    s.player.hp = Math.min(s.player.maxHp, s.player.hp + 18);
    s.player.slamCooldown = 0;
    s.player.dodgeCooldown = 0;
    s.player.invulnerableTime = 1;
  }

  _emit(type, payload = {}) {
    this.onEvent({ ...payload, type });
  }
}
