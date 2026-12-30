import { GameEngine, WAVES, POWERS, ARENA_BOUNDS } from './engine.js?v=10';
import { GameRenderer } from './renderer.js?v=10';
import { GameAudio } from './audio.js?v=10';
import { StartupIntro, loadStartupImage } from './boot.js?v=10';

const POWER_UI = Object.freeze({
  rage: { label: 'RAGE', icon: 'm5 12 4 3 7-10 7 10 4-3-2 14H7Z', hint: '9 seconds of triple damage!' },
  thunder: { label: 'THUNDER', icon: 'm19 3-13 15h9l-3 11 15-17h-10Z', hint: 'Lightning chains through the crowd.' },
  frost: { label: 'FROST', icon: 'M16 3v26M5 9l22 14M5 23 27 9M12 6l4 4 4-4M12 26l4-4 4 4M6 13l5 1-1-5M22 23l-1-5 5 1M6 19l5-1-1 5M22 9l-1 5 5-1', hint: 'Freeze them, then shatter their defenses.' },
  meteor: { label: 'METEOR', icon: 'm17 3-7 11m16-9-8 11m12-3-9 8M19 17a8 8 0 1 1-11-3M7 21l3-3 4 2 1 4-4 3Z', hint: 'Explosive hits. Meteors from above.' },
  titan: { label: 'TITAN', icon: 'm16 3 11 5v9c0 6-7 10-11 13C12 27 5 23 5 17V8Zm-6 13 4 4 8-9', hint: '45 armor, restored health and heavy knockback.' },
});
const MAJOR_ENEMY_NAMES = Object.freeze({ boss: 'Baron Bristle', golem: 'Obsidian Golem', behemoth: 'Frostfang' });

const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(el => [el.id, el]));
const STORAGE_PREFIX = 'p4p-smash-';
// Read the old namespace once per missing key to retain existing V4–V9 saves.
const LEGACY_STORAGE_PREFIX = 'p4p-rumble-';
const storage = {
  get(key, fallback) {
    try {
      let raw = localStorage.getItem(STORAGE_PREFIX + key);
      if (raw === null) {
        raw = localStorage.getItem(LEGACY_STORAGE_PREFIX + key);
        if (raw !== null) {
          const value = JSON.parse(raw);
          try { localStorage.setItem(STORAGE_PREFIX + key, raw); } catch {}
          return value ?? fallback;
        }
      }
      return raw === null ? fallback : JSON.parse(raw) ?? fallback;
    } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value)); } catch {} }
};
for (const key of ['audio-v6', 'auto-v3', 'best', 'last-run']) storage.get(key, null);
let startupIntro;
let landscapeReady = false, orientationPaused = false, pendingStart = false, fullscreenPending = false;
function layoutGame() {
  const vv = window.visualViewport;
  const width = vv?.width || innerWidth, height = vv?.height || innerHeight;
  const rotated = height >= width;
  landscapeReady = !rotated;
  document.body.dataset.orientation = landscapeReady ? 'landscape' : 'portrait';
  const booting = !startupIntro?.dismissed;
  ui.game.setAttribute('aria-hidden', String(booting || !landscapeReady));
  ui.game.inert = booting || !landscapeReady;
  ui.orientationGate.inert = booting;
  ui.orientationGate.setAttribute('aria-hidden', String(booting || landscapeReady));
  const logicalWidth = Math.max(width, height), logicalHeight = Math.min(width, height);
  ui.game.dataset.rotated = String(rotated);
  ui.game.style.width = logicalWidth + 'px';
  ui.game.style.height = logicalHeight + 'px';
  ui.game.style.left = ((vv?.offsetLeft || 0) + width / 2) + 'px';
  ui.game.style.top = ((vv?.offsetTop || 0) + height / 2) + 'px';
  ui.game.style.setProperty('--game-width', logicalWidth + 'px');
  ui.game.classList.toggle('compact', logicalHeight < 550);
  ui.game.classList.toggle('short', logicalHeight < 340);
  ui.game.classList.toggle('small', logicalWidth < 1000);
  return landscapeReady;
}
layoutGame();
const renderer = new GameRenderer(ui.arena);
const audio = new GameAudio({ onStateChange: updateSound });
audio.setEnabled(storage.get('audio-v6', true));
const input = { x: 0, y: 0, attack: false, auto: false };
const keys = new Set(), punchPointers = new Set();
let joystickPointer = null, joystickClient = null, joystick = { x: 0, y: 0 }, target = null;
let autoPunch = storage.get('auto-v3', false), bannerUntil = 0, toastTimer = null;
let lastFrame = 0, elapsedPaint = 0, resultTimer = null, runNumber = 0;
let lastCombo = 0, lastRageReady = false, modalPriorFocus = null, shownPoints = -1;
const threatHints = new Set();
const engine = new GameEngine({ onEvent: handleEvent });
startupIntro = new StartupIntro({
  intro: ui.bootIntro, progress: ui.bootProgress, fill: ui.bootFill,
  percent: ui.bootPercent, status: ui.bootStatus, reducedMotion: renderer.reduceMotion,
  onReady: () => {
    document.body.dataset.boot = 'ready';
    ui.startButton.disabled = false; ui.startButton.setAttribute('aria-busy', 'false');
    ui.rotateButton.disabled = false;
    resizeGame();
    (landscapeReady ? ui.startButton : ui.rotateButton).focus({ preventScroll: true });
  },
});
startupIntro.setVisible(!document.hidden);
ui.bootIntro.focus({ preventScroll: true });

function updateSound(status = audio.status) {
  const blocked = status.enabled && (status.needsGesture || (!status.ready && status.failed));
  const partial = status.enabled && status.ready && status.failed;
  ui.soundButton.dataset.status = !status.enabled ? 'off' : blocked ? 'blocked' : 'on';
  ui.soundButton.setAttribute('aria-pressed', String(status.enabled));
  ui.soundButton.setAttribute('aria-label', blocked ? 'Start music and sound effects' : status.enabled ? 'Mute music and sound effects' : 'Enable music and sound effects');
  ui.soundButton.title = blocked ? 'Tap to start sound' : partial ? 'Some audio could not load. Toggle sound off and on to retry.' : status.enabled ? 'Music and sound effects on' : 'Music and sound effects off';
  ui.soundLabel.textContent = blocked ? 'TAP' : partial ? status.musicReady ? 'MUS' : 'SFX' : status.enabled ? 'ON' : 'OFF';
  ui.soundWaves.toggleAttribute('hidden', !status.enabled || blocked);
  ui.soundMute.toggleAttribute('hidden', status.enabled && !blocked);
  ui.game.dataset.audio = !status.enabled ? 'off' : blocked ? 'blocked' : status.playingMusic ? 'playing' : 'ready';
}
function unlockAudio() { void audio.unlock(); }
function timeFormat(seconds) { const n = Math.floor(seconds); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; }
function toast(message, ms = 2300) { clearTimeout(toastTimer); ui.toast.textContent = message; ui.toast.hidden = false; toastTimer = setTimeout(() => ui.toast.hidden = true, ms); }
function saveRun(finished = false) {
  const s = engine.state;
  let total = 0, completed = 0;
  for (const w of WAVES) { total += w.reward; if (s.points >= total) completed++; }
  storage.set('last-run', { points: s.points, kills: s.totalKills, waves: completed, maxCombo: s.maxCombo, elapsed: Math.round(s.elapsed), finished, recordedAt: new Date().toISOString() });
  if (s.points > storage.get('best', 0)) storage.set('best', s.points);
}
function showBanner(label, title, sub, seconds = 2.3) {
  ui.bannerLabel.textContent = label; ui.bannerTitle.textContent = title; ui.bannerSub.textContent = sub;
  ui.waveBanner.hidden = false; bannerUntil = engine.state.elapsed + seconds;
  ui.waveBanner.style.animation = 'none'; void ui.waveBanner.offsetWidth; ui.waveBanner.style.animation = '';
}
function handleEvent(event) {
  renderer.effect(event);
  audio.handleEvent(event);
  if (event.type === 'waveStart') {
    const w = WAVES[engine.state.waveIndex];
    showBanner(`WAVE ${engine.state.waveIndex + 1} / 5`, w.name, `${w.count} enemies · Clear for +${w.reward} points`);
  }
  if (event.type === 'waveClear') {
    window.P4PPoints?.points(engine.state.points);
    const s = engine.state, w = WAVES[s.waveIndex];
    if (s.waveIndex < 4) showBanner(`+${w.reward} GAME POINTS`, 'Wave cleared!', 'Catch your breath. The next crowd is coming.', 2.7);
    saveRun();
  }
  if (event.type === 'bossSpawn') showBanner('THE FINAL CHALLENGER', 'Baron Bristle', 'Jump or dodge the red circle. Take the throne.', 3);
  if (event.type === 'giantSpawn') showBanner('BIG ROAR. SMALL BITE.', event.name || MAJOR_ENEMY_NAMES[event.enemyType], event.enemyType === 'golem' ? 'A stone showoff. His quakes deal only 2 health damage.' : 'A wild, howling giant. His charges deal only 3 health damage.', 2.7);
  if (event.type === 'powerStart' || event.type === 'rageStart') { clearTimeout(toastTimer); ui.waveBanner.hidden = true; ui.toast.hidden = true; }
  if (event.type === 'powerActivated') toast(`${(event.showName || event.name).toUpperCase()} · ${POWER_UI[event.power]?.hint || ''}`, 2300);
  if (event.type === 'enemySpawn' && event.enemyType === 'scarab' && !threatHints.has('scarab')) {
    threatHints.add('scarab'); toast('Ancient scarabs! Slam the crawling swarm.', 2200);
  }
  if ((event.type === 'enemyDropWarning' || (event.type === 'enemyWindup' && event.attackKind === 'drop')) && !threatHints.has('drop')) {
    threatHints.add('drop'); toast('Red landing ring? Dodge the sky attack!', 2200);
  }
  if (event.type === 'pickup') toast(event.heal > 0 ? 'Banana break. Health restored!' : 'Banana collected.', 1100);
  if (event.type === 'victory' || event.type === 'defeat') {
    window.P4PPoints?.end(engine.state.points);
    saveRun(true); clearInput(); audio.setActive(false);
    const currentRun = runNumber;
    clearTimeout(resultTimer);
    resultTimer = setTimeout(() => { if (currentRun === runNumber && ['won', 'lost'].includes(engine.state.mode)) showResults(); }, event.type === 'victory' ? 1700 : 900);
  }
}
function clearInput() {
  keys.clear(); punchPointers.clear(); joystick = { x: 0, y: 0 }; target = null;
  input.x = input.y = 0; input.attack = false; joystickPointer = null; joystickClient = null;
  ui.joystickThumb.style.transform = ''; ui.punchButton.classList.remove('pressed');
}
function clearVisualEffects() {
  for (const name of ['effects', 'texts', 'rings', 'streaks', 'powerEffects']) renderer[name]?.splice(0);
}
function newRun() {
  if (!startupIntro.dismissed || startupIntro.failed) return;
  if (!landscapeReady) { pendingStart = true; return; }
  orientationPaused = false; pendingStart = false; lastFrame = 0;
  runNumber++; clearTimeout(resultTimer); clearTimeout(toastTimer); ui.toast.hidden = true;
  clearInput(); threatHints.clear(); bannerUntil = 0; lastCombo = 0; lastRageReady = false;
  clearVisualEffects();
  for (const id of ['menu', 'pauseScreen', 'results', 'howScreen']) ui[id].hidden = true;
  ui.hud.hidden = false; ui.controls.hidden = false; ui.pauseButton.hidden = false; ui.bossHud.hidden = true;
  ui.pauseButton.setAttribute('aria-label', 'Pause game');
  audio.setActive(true, { restart: true });
  window.P4PPoints?.start(); engine.start(); updateHud();
}
function startGame() {
  if (!startupIntro.dismissed || startupIntro.failed) return;
  unlockAudio();
  if (!landscapeReady) { pendingStart = true; void enterFullscreen(); return; }
  newRun(); document.activeElement?.blur();
}
async function enterFullscreen() {
  if (!startupIntro.dismissed || startupIntro.failed) return;
  if (fullscreenPending) return;
  fullscreenPending = true;
  try {
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        else if (document.documentElement.webkitRequestFullscreen) await document.documentElement.webkitRequestFullscreen();
      }
    } catch { /* Landscape remains mandatory when fullscreen is unavailable. */ }
    try { if (screen.orientation?.lock) await screen.orientation.lock('landscape'); } catch {}
  } finally { fullscreenPending = false; resizeGame(); }
}
function returnToMenu() {
  if (!startupIntro.dismissed || startupIntro.failed) return;
  audio.setActive(false, { restart: true });
  orientationPaused = false; pendingStart = false;
  runNumber++; clearTimeout(resultTimer); clearTimeout(toastTimer); ui.toast.hidden = true; clearInput(); clearVisualEffects();
  window.P4PPoints?.end(engine.state.points); engine.reset();
  for (const id of ['pauseScreen', 'results', 'howScreen', 'hud', 'controls', 'pauseButton', 'waveBanner', 'bossHud', 'comboDisplay']) ui[id].hidden = true;
  ui.menu.hidden = false; ui.startButton.focus({ preventScroll: true });
}
function pauseGame(reason = 'manual') {
  if (!engine.pause()) return;
  audio.setActive(false);
  clearInput(); ui.pauseScreen.hidden = false; ui.controls.hidden = true;
  orientationPaused = reason === 'orientation';
  ui.pauseCopy.textContent = orientationPaused ? 'Turn your phone sideways, then resume the fight.' : 'Your kingdom can wait a minute.';
  ui.pauseButton.setAttribute('aria-label', 'Resume game'); ui.resumeButton.focus({ preventScroll: true });
}
function resumeGame() {
  if (!startupIntro.dismissed || startupIntro.failed) return;
  unlockAudio();
  if (!landscapeReady) { void enterFullscreen(); return; }
  if (!engine.resume()) return;
  audio.setActive(true);
  orientationPaused = false; lastFrame = 0;
  ui.pauseScreen.hidden = true; ui.controls.hidden = false;
  ui.pauseButton.setAttribute('aria-label', 'Pause game'); ui.resumeButton.blur();
}
function showHow() { if (!startupIntro.dismissed || startupIntro.failed) return; modalPriorFocus = document.activeElement; ui.howScreen.hidden = false; ui.closeHow.focus({ preventScroll: true }); }
function closeHow() { ui.howScreen.hidden = true; modalPriorFocus?.focus({ preventScroll: true }); }
function showResults() {
  const s = engine.state, won = s.mode === 'won';
  ui.controls.hidden = true; ui.pauseButton.hidden = true; ui.waveBanner.hidden = true; ui.results.hidden = false;
  ui.resultEyebrow.textContent = won ? 'THE PALACE IS YOURS' : 'EVERY KING HAS AN OFF DAY';
  ui.resultTitle.textContent = won ? 'Still the king.' : 'Down, not dethroned.';
  ui.resultCopy.textContent = won ? `${s.totalEnemies} beasts, bugs and monsters. One undefeated crown.` : 'Your completed-wave points are safe. Ready for round two?';
  ui.resultPoints.textContent = s.points; ui.resultKills.textContent = s.totalKills; ui.resultCombo.textContent = s.maxCombo; ui.resultTime.textContent = timeFormat(s.elapsed);
  let earnedTotal = 0;
  ui.resultWaves.replaceChildren(...WAVES.map((w, i) => {
    earnedTotal += w.reward; const earned = s.points >= earnedTotal, el = document.createElement('span');
    el.className = earned ? 'earned' : ''; el.textContent = earned ? `+${w.reward}` : '—'; el.title = `Wave ${i + 1}: ${earned ? w.reward + ' points' : 'not completed'}`; return el;
  }));
  ui.againButton.focus({ preventScroll: true });
}
function updateHud() {
  const s = engine.state, p = s.player, w = WAVES[s.waveIndex], hp = Math.max(0, Math.ceil(p.hp / p.maxHp * 100));
  const nextPower = POWERS[s.powerIndex] || POWERS[0];
  const activePower = POWERS.find(power => power.id === s.activePower);
  const displayedPower = activePower || nextPower;
  const powerUI = POWER_UI[displayedPower.id];
  const powerBlocked = p.rageMeter < 100 || p.powerTime > 0 || s.cinematicTime > 0 || p.slamActive || p.pendingSlam;
  ui.hpBar.style.width = hp + '%'; ui.hpText.textContent = hp + '%';
  ui.hpText.title = p.shield > 0 ? `${Math.ceil(p.shield)} armor remaining` : 'Health';
  ui.hpBar.style.background = hp < 26 ? 'linear-gradient(#ff8762,#bd3436)' : '';
  ui.game.dataset.power = displayedPower.id;
  ui.game.dataset.powerActive = String(Boolean(activePower));
  ui.rageBar.style.width = (activePower ? Math.max(0, Math.min(100, p.powerTime / activePower.duration * 100)) : p.rageMeter) + '%';
  ui.rageCaption.textContent = activePower ? `${activePower.name.toUpperCase()} · ${Math.ceil(p.powerTime)}s` : `${p.rageMeter >= 100 ? 'READY' : 'BUILD'}: ${nextPower.name.toUpperCase()}`;
  ui.powerName.textContent = powerUI.label;
  ui.powerIcon.setAttribute('d', powerUI.icon);
  ui.rageButton.setAttribute('aria-label', activePower ? `${activePower.name} active. Next: ${nextPower.name}.` : `${nextPower.name} (R), ${Math.floor(p.rageMeter)} percent charged`);
  ui.rageButton.title = activePower ? `${activePower.name}: ${Math.ceil(p.powerTime)} seconds. ${s.activeShow?.name || activePower.personality}. Next: ${nextPower.name}.` : `${nextPower.name} · ${nextPower.temperament}. ${nextPower.description}`;
  ui.waveLabel.textContent = `WAVE ${s.waveIndex + 1} / 5`; ui.waveName.textContent = w.name;
  [...ui.wavePips.children].forEach((el, i) => el.className = i < s.waveIndex ? 'done' : i === s.waveIndex ? 'current' : '');
  if (shownPoints !== s.points) { ui.pointsText.innerHTML = `${s.points} <small>/ 50</small>`; shownPoints = s.points; }
  ui.foesText.textContent = `${s.waveKills} / ${w.count} foes`; ui.timeText.textContent = timeFormat(s.elapsed);
  ui.slamValue.textContent = p.slamCooldown > 0 ? Math.ceil(p.slamCooldown) + 's' : 'Q';
  ui.dodgeValue.textContent = p.dodgeCooldown > 0 ? Math.ceil(p.dodgeCooldown) + 's' : 'E';
  ui.jumpValue.textContent = p.spinKickActive ? 'SPIN' : p.z > 0 ? 'AIR' : p.jumpCooldown > 0 ? '…' : 'J';
  ui.rageValue.textContent = p.powerTime > 0 ? Math.ceil(p.powerTime) + 's' : p.rageMeter >= 100 ? 'READY' : Math.floor(p.rageMeter) + '%';
  const cooldowns = { slamButton: p.slamCooldown > 0 || p.slamActive, dodgeButton: p.dodgeCooldown > 0, jumpButton: p.z > 0 || p.jumpCooldown > 0 || p.slamActive, rageButton: powerBlocked };
  for (const [id, cooling] of Object.entries(cooldowns)) { ui[id].classList.toggle('cooling', cooling); ui[id].setAttribute('aria-disabled', String(cooling)); }
  ui.rageButton.classList.toggle('ready', !powerBlocked);
  ui.rageButton.classList.toggle('active-power', Boolean(activePower));
  if (p.rageMeter >= 100 && !lastRageReady && !activePower && !s.cinematicTime) toast(`${nextPower.name} is ready. Tap ${powerUI.label} or press R!`, 2000);
  lastRageReady = p.rageMeter >= 100;
  ui.comboDisplay.hidden = s.combo < 3;
  if (s.combo !== lastCombo) { ui.comboNumber.textContent = s.combo; lastCombo = s.combo; }
  const boss = s.enemies.find(e => MAJOR_ENEMY_NAMES[e.type] && e.phase !== 'dead');
  ui.bossHud.hidden = !boss;
  if (boss) { ui.bossHpBar.style.width = Math.max(0, boss.hp / boss.maxHp * 100) + '%'; ui.bossName.textContent = MAJOR_ENEMY_NAMES[boss.type].toUpperCase(); ui.bossHud.dataset.enemy = boss.type; }
  if (!ui.waveBanner.hidden && s.elapsed >= bannerUntil) ui.waveBanner.hidden = true;
  ui.game.dataset.jumping = String(p.z > 0);
}
function updateAuto() { ui.autoButton.innerHTML = `AUTO PUNCH <b>${autoPunch ? 'ON' : 'OFF'}</b>`; ui.autoButton.setAttribute('aria-pressed', String(autoPunch)); }
function ability(name) {
  if (!startupIntro.dismissed || startupIntro.failed) return;
  if (!landscapeReady || !['playing', 'intermission'].includes(engine.state.mode) || engine.state.cinematicTime > 0) return;
  const success = engine[name]();
  if (!success && name === 'rage' && engine.state.player.powerTime <= 0) {
    const p = engine.state.player, power = POWERS[engine.state.powerIndex] || POWERS[0];
    toast(p.slamActive || p.pendingSlam ? 'Finish the ground pound, then unleash your power.' : p.rageMeter < 100 ? `Land more hits to charge ${power.name}.` : 'Your power is ready for the next fight.', 1500);
  }
}
function capture(el, pointerId) { try { el.setPointerCapture(pointerId); } catch {} }
function bindAbility(id, name) {
  ui[id].addEventListener('pointerdown', e => { e.preventDefault(); ability(name); });
  ui[id].addEventListener('click', e => { if (e.detail === 0) ability(name); });
}
ui.startButton.addEventListener('click', startGame); ui.againButton.addEventListener('click', startGame); ui.restartButton.addEventListener('click', startGame);
ui.quitButton.addEventListener('click', returnToMenu); ui.resultMenu.addEventListener('click', returnToMenu);
ui.pauseButton.addEventListener('click', () => engine.state.mode === 'paused' ? resumeGame() : pauseGame()); ui.resumeButton.addEventListener('click', resumeGame);
ui.rotateButton.addEventListener('click', () => { if (!startupIntro.dismissed || startupIntro.failed) return; unlockAudio(); if (['menu', 'won', 'lost'].includes(engine.state.mode)) pendingStart = true; void enterFullscreen(); });
ui.soundButton.addEventListener('click', () => {
  if (!startupIntro.dismissed || startupIntro.failed) return;
  const status = audio.status;
  if (status.enabled && !status.supported) { toast('Sound is unavailable in this browser. Open the game in Safari or Chrome.', 3500); return; }
  if (status.enabled && status.failed && !status.ready) { void audio.retry(); toast('Trying sound again…', 1200); return; }
  if (status.enabled && status.needsGesture) { unlockAudio(); return; }
  audio.setEnabled(!status.enabled);
  storage.set('audio-v6', audio.enabled);
  if (audio.enabled) { if (status.failed) void audio.retry(); else unlockAudio(); }
});
ui.howButton.addEventListener('click', showHow); ui.closeHow.addEventListener('click', closeHow); ui.pointsInfo.addEventListener('click', showHow); ui.howPlay.addEventListener('click', startGame);
ui.autoButton.addEventListener('click', () => { if (!startupIntro.dismissed || startupIntro.failed) return; autoPunch = !autoPunch; storage.set('auto-v3', autoPunch); updateAuto(); toast(autoPunch ? 'Auto-punch on. Move close to the beasts.' : 'Auto-punch off. Hold Punch or Space to attack.'); });
for (const [id, name] of [['jumpButton', 'jump'], ['slamButton', 'slam'], ['dodgeButton', 'dodge'], ['rageButton', 'rage']]) bindAbility(id, name);
ui.punchButton.addEventListener('pointerdown', e => { e.preventDefault(); if (!startupIntro.dismissed || !landscapeReady || !['playing', 'intermission'].includes(engine.state.mode)) return; capture(ui.punchButton, e.pointerId); punchPointers.add(e.pointerId); ui.punchButton.classList.add('pressed'); ability('punch'); });
ui.punchButton.addEventListener('click', e => { if (e.detail === 0) ability('punch'); });
ui.joystick.addEventListener('pointerdown', e => { e.preventDefault(); if (!startupIntro.dismissed || !landscapeReady || joystickPointer !== null) return; joystickPointer = e.pointerId; capture(ui.joystick, e.pointerId); target = null; moveStick(e); });
window.addEventListener('pointermove', e => { if (e.pointerId === joystickPointer) { e.preventDefault(); moveStick(e); } }, { passive: false });
function releasePointer(e) {
  punchPointers.delete(e.pointerId); ui.punchButton.classList.toggle('pressed', punchPointers.size > 0);
  if (e.pointerId === joystickPointer) { joystickPointer = null; joystickClient = null; joystick = { x: 0, y: 0 }; ui.joystickThumb.style.transform = ''; }
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) window.addEventListener(type, releasePointer);
function moveStick(e) {
  joystickClient = { clientX: e.clientX, clientY: e.clientY };
  const rect = ui.joystick.getBoundingClientRect(), max = ui.joystick.clientWidth * .30;
  const dx = e.clientX - rect.left - rect.width / 2, dy = e.clientY - rect.top - rect.height / 2;
  const rotated = ui.game.dataset.rotated === 'true';
  let x = rotated ? dy * ui.joystick.clientWidth / rect.height : dx * ui.joystick.clientWidth / rect.width;
  let y = rotated ? -dx * ui.joystick.clientHeight / rect.width : dy * ui.joystick.clientHeight / rect.height;
  if (!Number.isFinite(x) || !Number.isFinite(y) || max <= 0) return;
  const len = Math.hypot(x, y); if (len > max) { x = x / len * max; y = y / len * max; }
  joystick = { x: x / max, y: y / max }; ui.joystickThumb.style.transform = `translate(${x}px,${y}px)`;
}
ui.arena.addEventListener('pointerdown', e => { if (!landscapeReady || engine.state.mode !== 'playing' || e.pointerType === 'touch') return; const pos = renderer.screenToWorld(e.clientX, e.clientY); target = { x: Math.max(ARENA_BOUNDS.left, Math.min(ARENA_BOUNDS.right, pos.x)), y: Math.max(ARENA_BOUNDS.top, Math.min(ARENA_BOUNDS.bottom, pos.y)) }; });
const gameKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyJ', 'KeyQ', 'KeyE', 'KeyR', 'KeyP', 'Escape']);
const keyCode = e => e.code || ({ ' ': 'Space', Escape: 'Escape', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight' }[e.key] || 'Key' + e.key?.toUpperCase());
window.addEventListener('keydown', e => {
  if (startupIntro.failed || document.body.dataset.boot === 'error') return;
  if (!startupIntro.dismissed) {
    if (e.key === 'Tab') { e.preventDefault(); ui.bootIntro.focus({ preventScroll: true }); }
    return;
  }
  if (e.key === 'Tab') {
    const modal = !landscapeReady ? ui.orientationGate : [ui.howScreen, ui.pauseScreen, ui.results].find(el => !el.hidden);
    if (modal) { const list = [...modal.querySelectorAll('button:not([hidden])')], first = list[0], last = list[list.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
    return;
  }
  if (!landscapeReady) return;
  const code = keyCode(e); if (!gameKeys.has(code)) return;
  if (code === 'Escape' && !ui.howScreen.hidden) { e.preventDefault(); closeHow(); return; }
  if (['menu', 'won', 'lost'].includes(engine.state.mode)) return;
  if (engine.state.mode === 'paused' && code === 'Space' && document.activeElement?.tagName === 'BUTTON') return;
  e.preventDefault();
  if (code === 'Escape' || code === 'KeyP') { if (!e.repeat) engine.state.mode === 'paused' ? resumeGame() : pauseGame(); return; }
  if (engine.state.mode === 'paused') return;
  keys.add(code); target = null;
  if (!e.repeat) { if (code === 'KeyJ') ability('jump'); if (code === 'KeyQ') ability('slam'); if (code === 'KeyE') ability('dodge'); if (code === 'KeyR') ability('rage'); }
});
window.addEventListener('keyup', e => keys.delete(keyCode(e)));
window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => { startupIntro.setVisible(!document.hidden); if (document.hidden) { clearInput(); pauseGame(); audio.setActive(false); } else { lastFrame = 0; resizeGame(); } });
window.addEventListener('pagehide', () => { clearInput(); pauseGame(); audio.setActive(false); });
function resizeGame() {
  const wasLandscape = landscapeReady;
  layoutGame(); renderer.resize();
  if (!landscapeReady) {
    if (wasLandscape) { clearInput(); pauseGame('orientation'); ui.rotateButton.focus({ preventScroll: true }); }
    return;
  }
  if (!wasLandscape && startupIntro.dismissed) {
    clearInput(); lastFrame = 0;
    if (engine.state.mode === 'paused') {
      if (orientationPaused) ui.pauseCopy.textContent = 'Landscape restored. Ready to take your throne back?';
      ui.resumeButton.focus({ preventScroll: true });
    } else if (!ui.howScreen.hidden) ui.closeHow.focus({ preventScroll: true });
    else if (!ui.results.hidden) ui.againButton.focus({ preventScroll: true });
    else if (engine.state.mode === 'menu') ui.startButton.focus({ preventScroll: true });
  } else if (joystickPointer !== null && joystickClient) {
    moveStick(joystickClient);
  }
  if (pendingStart && !document.hidden) newRun();
}
window.addEventListener('resize', resizeGame); window.visualViewport?.addEventListener('resize', resizeGame); window.visualViewport?.addEventListener('scroll', resizeGame);
window.addEventListener('orientationchange', () => { resizeGame(); setTimeout(resizeGame, 150); });
screen.orientation?.addEventListener?.('change', resizeGame);
ui.fullscreenButton.addEventListener('click', async () => {
  if (!startupIntro.dismissed || startupIntro.failed) return;
  try { if (document.fullscreenElement) await document.exitFullscreen(); else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.(); else await enterFullscreen(); } catch {}
  resizeGame();
});
for (const event of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(event, () => { resizeGame(); ui.fullscreenButton.setAttribute('aria-label', document.fullscreenElement || document.webkitFullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen'); });
document.addEventListener('contextmenu', e => { if (e.target.closest('#controls,#arena')) e.preventDefault(); });

function frame(now) {
  const dt = Math.min((now - (lastFrame || now)) / 1000, .06); lastFrame = now;
  startupIntro.update(dt, !document.hidden);
  if (!startupIntro.dismissed || !landscapeReady || document.hidden) { requestAnimationFrame(frame); return; }
  let x = joystick.x + (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let y = joystick.y + (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  if (target) { const p = engine.state.player, dx = target.x - p.x, dy = target.y - p.y, len = Math.hypot(dx, dy); if (len < 12) target = null; else { x = dx / len; y = dy / len; } }
  input.x = x; input.y = y; input.attack = punchPointers.size > 0 || keys.has('Space'); input.auto = autoPunch;
  try {
    engine.update(dt, input); renderer.render(engine.state, engine.state.mode === 'paused' ? 0 : dt);
    ui.game.classList.toggle('cinematic', engine.state.cinematicTime > 0); ui.game.dataset.mode = engine.state.mode;
    elapsedPaint += dt; if (elapsedPaint > .065) { if (!ui.hud.hidden) updateHud(); elapsedPaint = 0; }
  } catch (error) { clearInput(); audio.setActive(false); window.gorillaSmashFail(error); return; }
  requestAnimationFrame(frame);
}
updateAuto();
void audio.preload();
let coreCompleted = 0, coreTotal = 13, coverCompleted = 0;
const updateStartupAssets = () => startupIntro.setAssetProgress(coreCompleted + coverCompleted, coreTotal + 1);
const coreAssets = renderer.loadAssets(({ completed, total }) => { coreCompleted = completed; coreTotal = total; updateStartupAssets(); });
const coverAsset = loadStartupImage(new URL('./assets/cover.png', import.meta.url).href).then(() => { coverCompleted = 1; updateStartupAssets(); });
Promise.all([coreAssets, coverAsset]).then(() => { renderer.resize(); startupIntro.assetsSettled(); }).catch(error => { startupIntro.fail(); window.gorillaSmashFail(error); });
window.gorillaSmashBoot.ready = true;
ui.game.dataset.build = '10';
resizeGame();
requestAnimationFrame(frame);

// Play4Perks: no full screen button where the browser or the page does not allow it.
if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) ui.fullscreenButton.style.display = 'none';
