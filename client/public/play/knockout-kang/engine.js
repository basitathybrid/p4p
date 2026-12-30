/** Mr. M: KNOCKOUT KANG — deterministic demo rules; no account rewards. */
export const CONFIG = Object.freeze({
  maxHits: 100,
  hitsPerPoint: 5,
  maxPoints: 20,
  roundSeconds: 120,
  fixedStep: 1 / 240,
  maxFrameDelta: 0.05,
  maxHealth: 300,
  opponentMaxHealth: 100,
  jabDamage: 8,
  uppercutDamage: 14,
  headbuttDamage: 18,
  powerDamage: 38,
  counterDamageBonus: 2,
  knockdownMinSeconds: 3,
  knockdownMaxSeconds: 9,
  knockdownCinematicDuration: 3.0,
  knockdownRiseDuration: 2.2,
  recoverySitUpDuration: 0.8,
  recoveryHeadShakeDuration: 0.65,
  terminalCountDuration: 10,
  playerRecoveryChances: 3,
  playerRecoveryRanges: Object.freeze([Object.freeze([3, 5]), Object.freeze([5, 7]), Object.freeze([7, 9])]),
  recoveryHealth: Object.freeze([240, 180, 120]),
  getupGuardDuration: 0.9,
  maxStamina: 100,
  maxGuard: 100,
  punchCost: 6,
  repeatPunchCost: 9,
  punchCooldown: 0.24,
  alternatePunchCooldown: 0.20,
  repeatPunchCooldown: 0.34,
  punchAnimation: 0.16,
  punchRegenDelay: 0.16,
  uppercutCost: 14,
  uppercutCooldown: 0.95,
  uppercutRecovery: 0.44,
  uppercutAnimation: 0.44,
  uppercutCommitment: 0.18,
  uppercutStagger: 0.34,
  headbuttCost: 24,
  headbuttCooldown: 5,
  headbuttRecovery: 0.55,
  headbuttAnimation: 0.36,
  headbuttCommitment: 0.16,
  headbuttOpening: 1.08,
  headbuttStagger: 0.24,
  powerCost: 32,
  powerCooldown: 8,
  powerRecovery: 0.75,
  powerAnimation: 0.60,
  powerCommitment: 0.30,
  counterStagger: 0.12,
  comboStagger: 0.14,
  maxRecoveryStagger: 0.48,
  specialRegenDelay: 0.26,
  staminaRegen: 26,
  blockDrain: 6,
  guardDrain: 3,
  guardRegen: 32,
  dodgeCost: 14,
  dodgeCooldown: 0.78,
  dodgeDuration: 0.34,
  dodgeInvulnerabilityStart: 0.025,
  dodgeInvulnerabilityEnd: 0.285,
  duckCost: 10,
  duckCooldown: 0.8,
  duckDuration: 0.48,
  duckInvulnerabilityStart: 0.05,
  duckInvulnerabilityEnd: 0.40,
  perfectDodgeEnd: 0.15,
  perfectDodgeRefund: 8,
  counterRefund: 4,
  counterWindow: 0.88,
  perfectRecoveryBonus: 0.30,
  attackDuration: 0.14,
  guardDurations: Object.freeze([0.66, 0.56, 0.48, 0.42]),
  windupDurations: Object.freeze([0.72, 0.60, 0.50, 0.42]),
  recoveryDurations: Object.freeze([1.22, 1.14, 1.06, 1.00]),
  enemyDamage: Object.freeze([8, 9, 10, 11])
});

const ATTACK_TYPES = ['jab', 'elbow', 'jab', 'uppercut', 'hook', 'jab', 'body', 'jab'];
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export class BoxingEngine {
  constructor({ seed = 29, recoverySeed = seed, roundSeconds = CONFIG.roundSeconds } = {}) {
    this.seed = Number(seed) >>> 0;
    this.recoverySeed = Number(recoverySeed) >>> 0;
    this.roundSeconds = Number.isFinite(roundSeconds) && roundSeconds > 0 ? roundSeconds : CONFIG.roundSeconds;
    this._reset('ready');
  }

  _reset(state) {
    this.state = state;
    this.reason = null;
    this.elapsed = 0;
    this.totalElapsed = 0;
    this.timeLeft = this.roundSeconds;
    this.hits = 0;
    this.points = 0;
    this.difficulty = 0;
    this.knockdownRemaining = 0;
    this.knockdownDuration = 0;
    this.knockdownCount = 0;
    this.knockdownTarget = null;
    this.knockdownStage = null;
    this.knockdownLeadRemaining = 0;
    this.knockdownRiseRemaining = 0;
    this.playerKnockdownCount = 0;
    this.playerGetups = 0;
    this.recovery = null;
    this.countValue = 0;
    this.countElapsed = 0;
    this.recoverAtCount = null;
    this.recoveringElapsed = 0;
    this.recoveringProgress = 0;
    this.recoveryStage = null;
    this.recoveryStageProgress = 0;
    this.terminalDown = false;
    this.terminalDownReason = null;
    this._countedOut = false;
    this.player = {
      health: CONFIG.maxHealth, maxHealth: CONFIG.maxHealth,
      stamina: CONFIG.maxStamina, guard: CONFIG.maxGuard,
      blocking: false, dodging: false, invulnerable: false,
      dodgeDirection: 'left', dodgeElapsed: 0, dodgeRemaining: 0,
      dodgeDuration: CONFIG.dodgeDuration, dodgeCooldown: 0,
      ducking: false, duckRemaining: 0, duckElapsed: 0,
      duckDuration: CONFIG.duckDuration, duckCooldown: 0,
      punchSide: null, punchRemaining: 0, punchCooldown: 0,
      attackType: 'jab', attackTarget: 'head', attackRemaining: 0, attackDuration: CONFIG.punchAnimation,
      uppercutCooldown: 0, headbuttCooldown: 0, powerCooldown: 0,
      stunRemaining: 0, hurtRemaining: 0
    };
    this.opponent = {
      health: CONFIG.opponentMaxHealth, maxHealth: CONFIG.opponentMaxHealth,
      phase: 'guard', phaseDuration: 0, phaseRemaining: 0,
      phaseProgress: 0, windup: 0, window: 0,
      attackType: 'jab', attackSide: 'left', dodgeDirection: 'right',
      attackDamage: CONFIG.enemyDamage[0],
      attackGuardCost: 24, attackStaminaDamage: 0,
      comboIndex: 0, comboTotal: 1, comboInterrupted: false,
      counterWindow: 0, counterSource: null, hurtRemaining: 0
    };
    this._events = [];
    this._accumulator = 0;
    this._regenDelay = 0;
    this._guardRegenDelay = 0;
    this._rng = this.seed;
    this._knockdownRng = (this.recoverySeed ^ 0x9e3779b9) >>> 0;
    this._playerKnockdownRng = (this.recoverySeed ^ 0x85ebca6b) >>> 0;
    this._cycle = 0;
    this._combo = [];
    this._comboCancelled = false;
    this._perfectThisCycle = false;
    this._lastPunchSide = null;
    this._uppercutStaggered = false;
    this._headbuttStaggered = false;
    this._counterStaggered = false;
    this._comboStaggered = false;
    this._cleanJabChain = 0;
    this._recoveryStagger = 0;
    this._pendingStagger = 0;
  }

  _random() {
    // Reproducible game variation, not a security primitive.
    this._rng = (Math.imul(this._rng, 1664525) + 1013904223) >>> 0;
    return this._rng / 4294967296;
  }

  _emit(type, data = {}) {
    this._events.push({ type, elapsed: this.elapsed, totalElapsed: this.totalElapsed, ...data });
  }

  start() {
    this._reset('running');
    this._emit('start', { hits: 0, points: 0, timeLeft: this.timeLeft });
    this._enterGuard(true);
    return this.snapshot();
  }

  _setPhase(phase, duration) {
    Object.assign(this.opponent, {
      phase, phaseDuration: duration, phaseRemaining: duration, phaseProgress: 0,
      windup: phase === 'windup' ? duration : 0,
      window: phase === 'recovery' ? duration : 0
    });
    this._emit('phase', { phase, duration, comboIndex: this.opponent.comboIndex, comboTotal: this.opponent.comboTotal });
  }

  _enterGuard(first = false, minimumDuration = 0) {
    if (!first) this._cycle++;
    this._comboCancelled = false;
    this._perfectThisCycle = false;
    this.opponent.comboIndex = 0;
    this.opponent.comboInterrupted = false;
    this.opponent.counterWindow = 0;
    this.opponent.counterSource = null;
    this._uppercutStaggered = false;
    this._headbuttStaggered = false;
    this._counterStaggered = false;
    this._comboStaggered = false;
    this._cleanJabChain = 0;
    this._recoveryStagger = 0;
    this._pendingStagger = 0;
    const variation = Math.floor(this._random() * 3) * 0.04;
    this._setPhase('guard', Math.max(minimumDuration, first ? 0.9 : CONFIG.guardDurations[this.difficulty] + variation));
  }

  _beginKnockdown({ attackType, attackTarget, side, damage, counter, power }) {
    // A separate seeded stream keeps get-up durations independent of frame rate
    // and of how many guard phases a particular fighting policy encounters.
    const terminal = this.hits >= CONFIG.maxHits;
    let duration = CONFIG.terminalCountDuration;
    if (!terminal) {
      this._knockdownRng = (Math.imul(this._knockdownRng, 1664525) + 1013904223) >>> 0;
      const range = CONFIG.knockdownMaxSeconds - CONFIG.knockdownMinSeconds + 1;
      duration = CONFIG.knockdownMinSeconds + Math.floor(this._knockdownRng / 4294967296 * range);
      this.knockdownCount++;
    }
    this._startKnockdown('opponent', duration, terminal ? 'win' : null);
    this._emit('knockdown', { duration, cinematicDuration: CONFIG.knockdownCinematicDuration,
      count: this.knockdownCount, target: 'opponent', terminal, terminalDownReason: this.terminalDownReason,
      recoverAtCount: this.recoverAtCount,
      attackType, attackTarget, side, damage, counter, power, hits: this.hits, points: this.points,
      playerHealth: this.player.health, opponentHealth: 0 });
  }

  _beginPlayerKnockdown({ attackType, side }) {
    this.playerKnockdownCount++;
    const attempt = this.playerKnockdownCount;
    const terminal = attempt > CONFIG.playerRecoveryChances;
    let duration = CONFIG.terminalCountDuration;
    if (!terminal) {
      this._playerKnockdownRng = (Math.imul(this._playerKnockdownRng, 1664525) + 1013904223) >>> 0;
      const [min, max] = CONFIG.playerRecoveryRanges[attempt - 1];
      duration = min + Math.floor(this._playerKnockdownRng / 4294967296 * (max - min + 1));
    }
    this._startKnockdown('player', duration, terminal ? 'knockout' : null);
    this._emit('playerKnockdown', { target: 'player', count: attempt, attempt,
      duration, cinematicDuration: CONFIG.knockdownCinematicDuration,
      terminal, terminalDownReason: this.terminalDownReason, recoverAtCount: this.recoverAtCount,
      attackType, side, hits: this.hits, points: this.points,
      playerHealth: 0, opponentHealth: this.opponent.health });
  }

  _startKnockdown(target, duration, terminalReason = null) {
    // Count 1 occupies elapsed [0, 1). Recovery uses the last 2.2 seconds of
    // the selected N-second count window, never additional time after N.
    this.knockdownTarget = target;
    this.knockdownStage = 'cinematic';
    this.knockdownLeadRemaining = CONFIG.knockdownCinematicDuration;
    this.knockdownRiseRemaining = 0;
    this.knockdownDuration = duration;
    this.knockdownRemaining = duration;
    this.recovery = null;
    this.countValue = 0;
    this.countElapsed = 0;
    this.recoverAtCount = terminalReason ? null : duration;
    this.recoveringElapsed = 0;
    this.recoveringProgress = 0;
    this.recoveryStage = null;
    this.recoveryStageProgress = 0;
    this.terminalDown = Boolean(terminalReason);
    this.terminalDownReason = terminalReason;
    this._countedOut = false;
    this._comboCancelled = true;
    this._combo = [];
    this._pendingStagger = 0;
    this.opponent.comboInterrupted = true;
    this.opponent.counterWindow = 0;
    this.opponent.counterSource = null;
    this.player.blocking = false;
    this.player.dodging = false;
    this.player.ducking = false;
    this.player.invulnerable = false;
    this.player.dodgeRemaining = 0;
    this.player.duckRemaining = 0;
    this._setPhase('knockdown', duration);
  }

  _clearKnockdown() {
    this.knockdownTarget = null;
    this.knockdownStage = null;
    this.knockdownLeadRemaining = 0;
    this.knockdownRiseRemaining = 0;
    this.knockdownRemaining = 0;
    this.knockdownDuration = 0;
    this.recovery = null;
    this.countValue = 0;
    this.countElapsed = 0;
    this.recoverAtCount = null;
    this.recoveringElapsed = 0;
    this.recoveringProgress = 0;
    this.recoveryStage = null;
    this.recoveryStageProgress = 0;
    this.terminalDown = false;
    this.terminalDownReason = null;
  }

  _getUp() {
    const target = this.knockdownTarget;
    const duration = this.knockdownDuration;
    const countElapsed = this.countElapsed;
    const countValue = this.countValue;
    const recoverAtCount = this.recoverAtCount;
    if (target === 'player') {
      this.player.health = CONFIG.recoveryHealth[this.playerKnockdownCount - 1];
      this.playerGetups++;
      this.player.stunRemaining = 0;
      this.player.hurtRemaining = 0;
    } else this.opponent.health = CONFIG.opponentMaxHealth;
    this.opponent.hurtRemaining = 0;
    this._clearKnockdown();
    this._lastPunchSide = null;
    this._enterGuard(false, CONFIG.getupGuardDuration);
    if (target === 'player') {
      this._emit('playerGetup', { target, count: this.playerKnockdownCount, attempt: this.playerKnockdownCount,
        playerGetups: this.playerGetups, duration, countElapsed, countValue, recoverAtCount, health: this.player.health,
        hits: this.hits, points: this.points, playerHealth: this.player.health, opponentHealth: this.opponent.health });
    } else this._emit('getup', { target, count: this.knockdownCount, duration, countElapsed, countValue, recoverAtCount, health: this.opponent.health,
      hits: this.hits, points: this.points, playerHealth: this.player.health });
  }

  rise() {
    // Compatibility for earlier controllers: get-ups are automatic now.
    return false;
  }

  _updateRising() {
    this.knockdownStage = 'rising';
    this.recoveringElapsed = clamp(this.countElapsed - (this.knockdownDuration - CONFIG.knockdownRiseDuration), 0, CONFIG.knockdownRiseDuration);
    this.knockdownRiseRemaining = Math.max(0, CONFIG.knockdownRiseDuration - this.recoveringElapsed);
    this.recoveringProgress = this.recoveringElapsed / CONFIG.knockdownRiseDuration;
    const sit = CONFIG.recoverySitUpDuration, shake = CONFIG.recoveryHeadShakeDuration;
    if (this.recoveringElapsed < sit) {
      this.recoveryStage = 'sit-up';
      this.recoveryStageProgress = this.recoveringElapsed / sit;
    } else if (this.recoveringElapsed < sit + shake) {
      this.recoveryStage = 'head-shake';
      this.recoveryStageProgress = (this.recoveringElapsed - sit) / shake;
    } else {
      this.recoveryStage = 'stand';
      this.recoveryStageProgress = (this.recoveringElapsed - sit - shake) / (CONFIG.knockdownRiseDuration - sit - shake);
    }
    this.recoveryStageProgress = clamp(this.recoveryStageProgress, 0, 1);
  }

  _advanceKnockdown(dt) {
    if (this.knockdownStage === 'cinematic') {
      this.knockdownLeadRemaining = Math.max(0, this.knockdownLeadRemaining - dt);
      if (this.knockdownLeadRemaining <= 1e-8) {
        this.knockdownLeadRemaining = 0;
        this.knockdownStage = 'count';
        this.countValue = 1;
        this._emit('knockdownCountStart', { target: this.knockdownTarget,
          duration: this.knockdownDuration, countValue: 1, countElapsed: 0,
          recoverAtCount: this.recoverAtCount, terminal: this.terminalDown, terminalDownReason: this.terminalDownReason,
          count: this.knockdownTarget === 'player' ? this.playerKnockdownCount : this.knockdownCount });
      }
      return;
    }
    this.countElapsed = Math.min(this.knockdownDuration, this.countElapsed + dt);
    this.knockdownRemaining = Math.max(0, this.knockdownDuration - this.countElapsed);
    this.opponent.phaseRemaining = this.knockdownRemaining;
    this.opponent.phaseProgress = clamp(1 - this.knockdownRemaining / this.knockdownDuration, 0, 1);
    if (this.knockdownRemaining <= 1e-8) {
      // Resolve N before deriving count N+1, so standing never flashes the next
      // referee number. A terminal ten remains visible for the whole 9–10s.
      this.countElapsed = this.knockdownDuration;
      this.countValue = Math.min(CONFIG.terminalCountDuration, Math.ceil(this.knockdownDuration));
      if (this.terminalDown) {
        this._countedOut = true;
        this.finish(this.terminalDownReason);
      } else this._getUp();
      return;
    }
    this.countValue = Math.min(CONFIG.terminalCountDuration, 1 + Math.floor(this.countElapsed + 1e-8));
    if (!this.terminalDown && this.countElapsed + 1e-8 >= this.knockdownDuration - CONFIG.knockdownRiseDuration) this._updateRising();
  }

  _buildCombo() {
    const d = this.difficulty;
    const count = d === 0 ? 1 : d === 1 ? (this._cycle % 3 === 0 ? 2 : 1) : d === 2 ? (this._cycle % 3 === 0 ? 3 : 2) : (this._cycle % 3 === 1 ? 2 : 3);
    const offset = this.seed % ATTACK_TYPES.length;
    this._combo = Array.from({ length: count }, (_, i) => {
      const type = ATTACK_TYPES[(this._cycle * 3 + i + offset) % ATTACK_TYPES.length];
      const side = (this._cycle + i + (this.seed % 2)) % 2 ? 'right' : 'left';
      const extraTime = type === 'elbow' ? 0.06 : type === 'hook' ? 0.04 : ['uppercut', 'body'].includes(type) ? 0.08 : 0;
      const staminaDamage = type === 'body' ? 14 + d * 2 : 0;
      return {
        type, side,
        dodgeDirection: side === 'left' ? 'right' : 'left',
        windup: Math.max(0.35, CONFIG.windupDurations[d] - (i ? 0.06 : 0) + extraTime),
        damage: CONFIG.enemyDamage[d] + (['hook', 'elbow'].includes(type) ? 2 : ['uppercut', 'body'].includes(type) ? 3 : 0),
        guardCost: 24 + d * 3 + (type === 'elbow' ? 18 : type === 'uppercut' ? 8 : type === 'hook' ? 5 : 0),
        staminaCost: 7 + d + Math.ceil(staminaDamage * 0.4),
        staminaDamage
      };
    });
    this.opponent.comboTotal = count;
  }

  _enterWindup(index) {
    const attack = this._combo[index];
    Object.assign(this.opponent, {
      attackType: attack.type, attackSide: attack.side,
      dodgeDirection: attack.dodgeDirection, attackDamage: attack.damage,
      attackGuardCost: attack.guardCost, attackStaminaDamage: attack.staminaDamage,
      comboIndex: index + 1
    });
    this._setPhase('windup', attack.windup);
    this._emit('enemyWindup', {
      attackType: attack.type, side: attack.side, dodgeDirection: attack.dodgeDirection,
      duration: attack.windup, damage: attack.damage,
      guardCost: attack.guardCost, staminaDamage: attack.staminaDamage,
      comboIndex: index + 1, comboTotal: this._combo.length
    });
  }

  _enterRecovery() {
    const duration = CONFIG.recoveryDurations[this.difficulty] + (this._perfectThisCycle ? CONFIG.perfectRecoveryBonus : 0) + Math.max(0, this._combo.length - 1) * 0.08 + this._pendingStagger;
    this._pendingStagger = 0;
    this._setPhase('recovery', duration);
  }

  _staggerRecovery(duration, attackType, { counter = false, combo = false } = {}) {
    if (this.hits >= CONFIG.maxHits || this.opponent.health <= 0) return 0;
    const added = Math.max(0, Math.min(duration, CONFIG.maxRecoveryStagger - this._recoveryStagger));
    if (added <= 1e-8) return 0;
    this._recoveryStagger += added;
    const o = this.opponent;
    if (o.phase === 'recovery') {
      o.phaseRemaining += added;
      o.phaseDuration += added;
      o.window = o.phaseRemaining;
      o.phaseProgress = clamp(1 - o.phaseRemaining / o.phaseDuration, 0, 1);
    } else this._pendingStagger += added;
    this._emit('stagger', { target: 'opponent', attackType, duration: added, counter, combo, total: this._recoveryStagger });
    return added;
  }

  _canDefend() {
    const p = this.player;
    if (p.attackRemaining <= 1e-8 || ['jab', 'bodyJab'].includes(p.attackType)) return true;
    const committedFor = p.attackDuration - p.attackRemaining;
    return committedFor + 1e-8 >= CONFIG[`${p.attackType}Commitment`];
  }

  _cancelAttackAnimation() {
    // Canceling into defense never refunds stamina or resets action cooldowns.
    this.player.attackRemaining = 0;
    this.player.punchRemaining = 0;
  }

  punch(side = 'left') {
    if (!['left', 'right'].includes(side)) return false;
    return this._playerAttack(this.player.ducking ? 'bodyJab' : 'jab', side);
  }

  uppercut() {
    return this._playerAttack('uppercut', 'right');
  }

  headbutt() {
    return this._playerAttack('headbutt', 'center');
  }

  powerPunch() {
    return this._playerAttack('power', 'right');
  }

  _playerAttack(attackType, side) {
    if (this.state !== 'running' || this.knockdownTarget !== null) return false;
    const p = this.player;
    const bodyJab = attackType === 'bodyJab';
    const special = !['jab', 'bodyJab'].includes(attackType);
    if (p.blocking || p.dodging || (p.ducking && !bodyJab) || (bodyJab && !p.ducking) ||
        p.stunRemaining > 0 || p.punchCooldown > 1e-8) return false;
    if (special && p[`${attackType}Cooldown`] > 1e-8) return false;
    const repeated = !special && this._lastPunchSide === side;
    const alternating = !special && this._lastPunchSide !== null && !repeated;
    const cost = special ? CONFIG[`${attackType}Cost`] : repeated ? CONFIG.repeatPunchCost : CONFIG.punchCost;
    if (p.stamina + 1e-8 < cost) return false;
    p.stamina = Math.max(0, p.stamina - cost);
    p.punchSide = side;
    p.attackType = attackType;
    p.attackTarget = bodyJab ? 'body' : 'head';
    const target = p.attackTarget;
    p.attackDuration = special ? CONFIG[`${attackType}Animation`] : CONFIG.punchAnimation;
    p.attackRemaining = p.attackDuration;
    p.punchRemaining = p.attackDuration;
    p.punchCooldown = special ? CONFIG[`${attackType}Recovery`] : repeated ? CONFIG.repeatPunchCooldown : alternating ? CONFIG.alternatePunchCooldown : CONFIG.punchCooldown;
    if (special) p[`${attackType}Cooldown`] = CONFIG[`${attackType}Cooldown`];
    this._lastPunchSide = special ? null : side;
    this._regenDelay = special ? CONFIG.specialRegenDelay : CONFIG.punchRegenDelay;
    // One accepted-strike event for existing accuracy metrics, including specials.
    // A body jab shares all normal jab resources. Starting it never restarts
    // the duck timer or extends high-strike avoidance beyond the original duck.
    this._emit('punch', { attackType, target, side, cost, alternating, cooldown: p.punchCooldown, duration: p.attackDuration });

    if (attackType === 'headbutt' && this.opponent.phase === 'guard') {
      this._cleanJabChain = 0;
      this._comboCancelled = true;
      this.opponent.comboInterrupted = true;
      this.opponent.counterWindow = CONFIG.headbuttOpening;
      this.opponent.counterSource = 'headbutt';
      this.opponent.hurtRemaining = 0.24;
      this._setPhase('recovery', CONFIG.headbuttOpening);
      this._emit('blocked', { by: 'opponent', attackType, target, side, phase: 'guard', reason: 'guard-break', hits: this.hits, points: this.points });
      this._emit('guardBreak', { target: 'opponent', source: 'headbutt', attackType, counterWindow: CONFIG.headbuttOpening });
      return true;
    }

    const counter = this.opponent.counterWindow > 0;
    const counterSource = counter ? this.opponent.counterSource : null;
    if (this.opponent.phase !== 'recovery' && !counter) {
      this._cleanJabChain = 0;
      this._emit(this.opponent.phase === 'guard' ? 'blocked' : 'whiff', {
        by: 'opponent', attackType, target, side, phase: this.opponent.phase,
        reason: this.opponent.phase === 'guard' ? 'guarded' : 'out-of-window', hits: this.hits, points: this.points
      });
      return true;
    }

    this.hits = Math.min(CONFIG.maxHits, this.hits + 1);
    const strikeDamage = CONFIG[`${special ? attackType : 'jab'}Damage`] + (counter ? CONFIG.counterDamageBonus : 0);
    const beforeHealth = this.opponent.health;
    const terminal = this.hits === CONFIG.maxHits;
    this.opponent.health = terminal ? 0 : Math.max(0, beforeHealth - strikeDamage);
    const damage = beforeHealth - this.opponent.health;
    this._cleanJabChain = !special ? alternating ? this._cleanJabChain + 1 : 1 : 0;
    const combo = this._cleanJabChain >= 3 && !this._comboStaggered;
    const power = attackType === 'power' ? 2.2 : attackType === 'headbutt' ? 1.7 : attackType === 'uppercut' ? 1.5 : combo ? 1.3 : counter ? 1.25 : 1;
    const reactionDuration = attackType === 'power' ? 0.36 : attackType === 'headbutt' ? 0.32 : attackType === 'uppercut' ? 0.28 : counter || combo ? 0.24 : 0.20;
    this.opponent.hurtRemaining = reactionDuration;
    const oldPoints = this.points;
    this.points = Math.min(CONFIG.maxPoints, Math.floor(this.hits / CONFIG.hitsPerPoint));
    this._emit('landed', { attackType, target, side, hits: this.hits, points: this.points, hitValue: 1,
      damage, strikeDamage, terminal, counter, counterSource, combo, power,
      reactionDuration, opponentHealth: this.opponent.health });
    if (counter) {
      this.opponent.counterWindow = 0;
      this.opponent.counterSource = null;
      p.stamina = Math.min(CONFIG.maxStamina, p.stamina + CONFIG.counterRefund);
      this._emit('counter', { attackType, target, side, source: counterSource, hits: this.hits, points: this.points, staminaRefund: CONFIG.counterRefund });
    }
    let stagger = 0;
    if (counter && !this._counterStaggered) {
      this._counterStaggered = true;
      stagger += CONFIG.counterStagger;
    }
    if (attackType === 'uppercut' && !this._uppercutStaggered) {
      this._uppercutStaggered = true;
      stagger += CONFIG.uppercutStagger;
    }
    if (attackType === 'headbutt' && !this._headbuttStaggered) {
      this._headbuttStaggered = true;
      stagger += CONFIG.headbuttStagger;
    }
    if (combo) {
      this._comboStaggered = true;
      stagger += CONFIG.comboStagger;
    }
    this._staggerRecovery(stagger, attackType, { counter, combo });
    if (this.points !== oldPoints) this._emit('score', { points: this.points, earned: this.points - oldPoints, hits: this.hits, maxPoints: CONFIG.maxPoints });
    const nextDifficulty = Math.min(3, Math.floor(this.hits / 25));
    if (nextDifficulty !== this.difficulty) {
      this.difficulty = nextDifficulty;
      this._emit('difficulty', { difficulty: this.difficulty, hits: this.hits });
    }
    if (this.opponent.health <= 0) this._beginKnockdown({ attackType, attackTarget: target, side, damage, counter, power });
    return true;
  }

  setBlock(held) {
    if (this.state !== 'running' && !(this.state === 'paused' && !held)) return false;
    if (this.knockdownTarget !== null) return false;
    const p = this.player;
    const next = Boolean(held);
    if (next && (p.dodging || p.ducking || p.stunRemaining > 0 || p.stamina < 1 || p.guard < 1 || !this._canDefend())) return false;
    if (next) this._cancelAttackAnimation();
    if (p.blocking !== next) {
      p.blocking = next;
      this._emit('block', { blocking: next });
    }
    return true;
  }

  dodge(direction = 'left') {
    if (!['left', 'right'].includes(direction) || this.state !== 'running' || this.knockdownTarget !== null) return false;
    const p = this.player;
    if (p.dodging || p.ducking || p.stunRemaining > 0 || p.dodgeCooldown > 1e-8 || p.stamina + 1e-8 < CONFIG.dodgeCost || !this._canDefend()) return false;
    this.setBlock(false);
    this._cancelAttackAnimation();
    p.stamina = Math.max(0, p.stamina - CONFIG.dodgeCost);
    p.dodging = true; p.invulnerable = false;
    p.dodgeDirection = direction; p.dodgeElapsed = 0;
    p.dodgeRemaining = CONFIG.dodgeDuration;
    p.dodgeCooldown = CONFIG.dodgeCooldown;
    this._regenDelay = 0.16;
    this._emit('dodge', { direction, cost: CONFIG.dodgeCost, duration: CONFIG.dodgeDuration });
    return true;
  }

  duck() {
    if (this.state !== 'running' || this.knockdownTarget !== null) return false;
    const p = this.player;
    if (p.blocking || p.dodging || p.ducking || p.stunRemaining > 0 || p.duckCooldown > 1e-8 ||
        p.stamina + 1e-8 < CONFIG.duckCost || !this._canDefend()) return false;
    this._cancelAttackAnimation();
    p.stamina = Math.max(0, p.stamina - CONFIG.duckCost);
    p.ducking = true;
    p.duckElapsed = 0;
    p.duckRemaining = CONFIG.duckDuration;
    p.duckCooldown = CONFIG.duckCooldown;
    this._regenDelay = CONFIG.punchRegenDelay;
    this._emit('duck', { cost: CONFIG.duckCost, duration: CONFIG.duckDuration, cooldown: CONFIG.duckCooldown });
    return true;
  }

  _guardBreak(source) {
    this.player.blocking = false;
    this.player.guard = 0;
    this.player.stunRemaining = Math.max(this.player.stunRemaining, 0.55);
    this._guardRegenDelay = 0.8;
    this._regenDelay = 0.35;
    this._emit('guardBreak', { target: 'player', source, stunDuration: 0.55, stamina: this.player.stamina });
  }

  _damagePlayer(amount, { blocked = false, side, attackType } = {}) {
    const actual = Math.min(this.player.health, Math.max(0, amount));
    this.player.health = Math.max(0, this.player.health - actual);
    this.player.hurtRemaining = blocked ? 0.12 : 0.25;
    if (!blocked) {
      this.player.stunRemaining = Math.max(this.player.stunRemaining, 0.26);
      this._cleanJabChain = 0;
      this._cancelAttackAnimation();
      this.player.ducking = false;
      this.player.duckRemaining = 0;
      this.player.dodging = false;
      this.player.dodgeRemaining = 0;
      this.player.invulnerable = false;
    }
    this._regenDelay = Math.max(this._regenDelay, blocked ? 0.12 : 0.35);
    this._emit('damage', { target: 'player', amount: actual, health: this.player.health, blocked, side, attackType });
    if (this.player.health <= 0) this._beginPlayerKnockdown({ side, attackType });
  }

  _resolveEnemyAttack() {
    const a = this._combo[this.opponent.comboIndex - 1];
    const p = this.player;
    const info = { attackType: a.type, side: a.side, comboIndex: this.opponent.comboIndex, comboTotal: this.opponent.comboTotal };
    if (p.invulnerable) {
      const perfect = p.dodgeElapsed <= CONFIG.perfectDodgeEnd && p.dodgeDirection === a.dodgeDirection;
      this._emit('enemyAttack', { ...info, outcome: 'dodged', damage: 0 });
      this._emit('dodgeSuccess', { ...info, direction: p.dodgeDirection, perfect });
      if (perfect) {
        this._comboCancelled = true;
        this._perfectThisCycle = true;
        this.opponent.comboInterrupted = true;
        this.opponent.counterWindow = CONFIG.counterWindow;
        this.opponent.counterSource = 'dodge';
        p.stamina = Math.min(CONFIG.maxStamina, p.stamina + CONFIG.perfectDodgeRefund);
        this._emit('perfectDodge', { ...info, direction: p.dodgeDirection, counterWindow: CONFIG.counterWindow, staminaRefund: CONFIG.perfectDodgeRefund });
      }
      return;
    }
    if (p.ducking && p.duckElapsed >= CONFIG.duckInvulnerabilityStart &&
        p.duckElapsed <= CONFIG.duckInvulnerabilityEnd && ['jab', 'hook', 'elbow'].includes(a.type)) {
      this._emit('enemyAttack', { ...info, outcome: 'ducked', damage: 0 });
      this._emit('duckSuccess', { ...info });
      return;
    }
    if (p.blocking) {
      const guarded = p.guard >= a.guardCost && p.stamina >= a.staminaCost;
      const spentStamina = Math.min(p.stamina, a.staminaCost);
      p.guard = Math.max(0, p.guard - a.guardCost);
      p.stamina = Math.max(0, p.stamina - a.staminaCost);
      if (a.staminaDamage) this._emit('staminaDamage', { ...info, target: 'player', amount: spentStamina, stamina: p.stamina, blocked: true });
      this._guardRegenDelay = 0.45;
      if (guarded) {
        const chip = Math.max(1, Math.round(a.damage * 0.12));
        this._emit('enemyAttack', { ...info, outcome: 'blocked', damage: chip });
        this._emit('blocked', { ...info, by: 'player', damage: chip, guardCost: a.guardCost, staminaCost: a.staminaCost });
        this._damagePlayer(chip, { blocked: true, side: a.side, attackType: a.type });
      } else {
        this._guardBreak('impact');
        const damage = Math.ceil(a.damage * 0.8);
        this._emit('enemyAttack', { ...info, outcome: 'guard-break', damage });
        this._damagePlayer(damage, { side: a.side, attackType: a.type });
      }
      return;
    }
    const staminaDamage = Math.min(p.stamina, a.staminaDamage);
    if (staminaDamage) {
      p.stamina -= staminaDamage;
      this._emit('staminaDamage', { ...info, target: 'player', amount: staminaDamage, stamina: p.stamina, blocked: false });
    }
    this._emit('enemyAttack', { ...info, outcome: 'hit', damage: a.damage, staminaDamage });
    this._damagePlayer(a.damage, { side: a.side, attackType: a.type });
  }

  pause() {
    if (this.state !== 'running') return false;
    this.state = 'paused'; this._accumulator = 0;
    this._emit('pause');
    return true;
  }

  resume() {
    if (this.state !== 'paused') return false;
    this.state = 'running'; this._accumulator = 0;
    this._emit('resume');
    return true;
  }

  finish(reason = 'skip') {
    if (this.state === 'finished') return false;
    if (!['win', 'knockout', 'time', 'skip'].includes(reason)) throw new RangeError('Unknown boxing finish reason');
    if (this.state === 'ready' ||
        (reason === 'win' && (this.hits !== CONFIG.maxHits || this.opponent.health !== 0 || !this._countedOut || this.terminalDownReason !== 'win')) ||
        (reason === 'knockout' && (this.player.health > 0 || !this._countedOut || this.terminalDownReason !== 'knockout')) ||
        (reason === 'time' && this.timeLeft > 1e-8)) return false;
    this.points = Math.min(CONFIG.maxPoints, Math.floor(this.hits / CONFIG.hitsPerPoint));
    this.state = 'finished'; this.reason = reason; this._accumulator = 0;
    const countedOut = ['win', 'knockout'].includes(reason) && this._countedOut;
    const terminalDownReason = this.terminalDownReason;
    const countTarget = this.knockdownTarget;
    this._clearKnockdown();
    if (countedOut) {
      this.countValue = CONFIG.terminalCountDuration;
      this.countElapsed = CONFIG.terminalCountDuration;
    }
    this.player.blocking = false; this.player.invulnerable = false;
    this.player.dodging = false; this.player.dodgeRemaining = 0;
    this.player.ducking = false; this.player.duckRemaining = 0;
    this._emit('finish', { reason, hits: this.hits, points: this.points, playerHealth: this.player.health,
      opponentHealth: this.opponent.health, timeLeft: this.timeLeft, totalElapsed: this.totalElapsed,
      knockdownCount: this.knockdownCount, playerKnockdownCount: this.playerKnockdownCount,
      playerGetups: this.playerGetups, countedOut, terminalDownReason, countTarget,
      countValue: this.countValue, countElapsed: this.countElapsed });
    return true;
  }

  step(dt) {
    if (this.state !== 'running' || !Number.isFinite(dt) || dt <= 0) return;
    this._accumulator += Math.min(CONFIG.maxFrameDelta, dt);
    while (this._accumulator + 1e-10 >= CONFIG.fixedStep && this.state === 'running') {
      this._accumulator -= CONFIG.fixedStep;
      this._stepFixed(CONFIG.fixedStep);
    }
    if (this.state !== 'running') this._accumulator = 0;
  }

  _stepFixed(dt) {
    const p = this.player, o = this.opponent;
    this.totalElapsed += dt;
    const down = this.knockdownTarget !== null;
    if (!down) {
      this.elapsed += dt;
      this.timeLeft = Math.max(0, this.roundSeconds - this.elapsed);
      if (this.timeLeft <= 1e-8) { this.timeLeft = 0; this.finish('time'); return; }
    }
    for (const key of ['punchCooldown', 'punchRemaining', 'attackRemaining', 'uppercutCooldown', 'headbuttCooldown', 'powerCooldown', 'dodgeCooldown', 'duckCooldown', 'stunRemaining', 'hurtRemaining']) p[key] = Math.max(0, p[key] - dt);
    this._regenDelay = Math.max(0, this._regenDelay - dt);
    this._guardRegenDelay = Math.max(0, this._guardRegenDelay - dt);
    o.counterWindow = Math.max(0, o.counterWindow - dt);
    if (o.counterWindow <= 0) o.counterSource = null;
    o.hurtRemaining = Math.max(0, o.hurtRemaining - dt);
    if (p.dodging) {
      p.dodgeElapsed = Math.min(CONFIG.dodgeDuration, p.dodgeElapsed + dt);
      p.dodgeRemaining = Math.max(0, CONFIG.dodgeDuration - p.dodgeElapsed);
      p.invulnerable = p.dodgeElapsed >= CONFIG.dodgeInvulnerabilityStart && p.dodgeElapsed <= CONFIG.dodgeInvulnerabilityEnd;
      if (p.dodgeRemaining <= 1e-8) { p.dodging = false; p.invulnerable = false; }
    }
    if (p.ducking) {
      p.duckElapsed = Math.min(CONFIG.duckDuration, p.duckElapsed + dt);
      p.duckRemaining = Math.max(0, CONFIG.duckDuration - p.duckElapsed);
      if (p.duckRemaining <= 1e-8) p.ducking = false;
    }
    if (p.blocking) {
      p.stamina = Math.max(0, p.stamina - CONFIG.blockDrain * dt);
      p.guard = Math.max(0, p.guard - CONFIG.guardDrain * dt);
      if (p.stamina <= 0 || p.guard <= 0) this._guardBreak('fatigue');
    } else {
      if (!p.dodging && !p.ducking && p.stunRemaining <= 0 && this._regenDelay <= 0) p.stamina = Math.min(CONFIG.maxStamina, p.stamina + CONFIG.staminaRegen * dt);
      if (this._guardRegenDelay <= 0) p.guard = Math.min(CONFIG.maxGuard, p.guard + CONFIG.guardRegen * dt);
    }

    if (down) {
      this._advanceKnockdown(dt);
      return;
    }

    o.phaseRemaining = Math.max(0, o.phaseRemaining - dt);
    o.phaseProgress = o.phaseDuration ? clamp(1 - o.phaseRemaining / o.phaseDuration, 0, 1) : 0;
    o.windup = o.phase === 'windup' ? o.phaseRemaining : 0;
    o.window = o.phase === 'recovery' ? o.phaseRemaining : 0;
    if (o.phaseRemaining > 1e-8) return;
    if (o.phase === 'guard') { this._buildCombo(); this._enterWindup(0); }
    else if (o.phase === 'windup') { this._setPhase('attack', CONFIG.attackDuration); this._resolveEnemyAttack(); }
    else if (o.phase === 'attack') {
      if (!this._comboCancelled && o.comboIndex < this._combo.length) this._enterWindup(o.comboIndex);
      else this._enterRecovery();
    } else this._enterGuard();
  }

  snapshot() {
    return {
      state: this.state, reason: this.reason, elapsed: this.elapsed, totalElapsed: this.totalElapsed, timeLeft: this.timeLeft,
      hits: this.hits, points: this.points, maxHits: CONFIG.maxHits, maxPoints: CONFIG.maxPoints,
      maxHealth: CONFIG.maxHealth, difficulty: this.difficulty,
      knockdownRemaining: this.knockdownRemaining, knockdownDuration: this.knockdownDuration,
      knockdownCount: this.knockdownCount,
      knockdownTarget: this.knockdownTarget, knockdownStage: this.knockdownStage,
      knockdownLeadRemaining: this.knockdownLeadRemaining, knockdownRiseRemaining: this.knockdownRiseRemaining,
      playerKnockdownCount: this.playerKnockdownCount, playerGetups: this.playerGetups,
      countValue: this.countValue, countElapsed: this.countElapsed, recoverAtCount: this.recoverAtCount,
      recoveringElapsed: this.recoveringElapsed, recoveringProgress: this.recoveringProgress,
      recoveryStage: this.recoveryStage, recoveryStageProgress: this.recoveryStageProgress,
      terminalDown: this.terminalDown, terminalDownReason: this.terminalDownReason,
      recovery: this.recovery ? { ...this.recovery } : null,
      player: { ...this.player }, opponent: { ...this.opponent }
    };
  }

  drainEvents() {
    const events = this._events; this._events = [];
    return events;
  }
}
