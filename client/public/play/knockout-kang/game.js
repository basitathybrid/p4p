import { BoxingEngine, CONFIG } from './engine.js?v=9';
import { FightAudio } from './audio.js?v=8';
import { guardGameInput } from './input-guard.js?v=8';

const $ = id => document.getElementById(id);
const app = $('app'), canvas = $('arena'), ctx = canvas.getContext('2d', { alpha: false });
guardGameInput(app);
const engine = new BoxingEngine({ seed: 29 });
const audio = new FightAudio(status => { $('sound').dataset.audio = status; });
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let width = 1, height = 1, dpr = 1, mode = 'ready', beforePause = 'running';
let clock = 0, lastFrame = performance.now(), countdown = 0, toastUntil = 0;
let assetsReady = false, portrait = false, sample = false, generation = 0;
let lobbyStage = null, bootAge = 0, bootLeaving = 0, bootDismissed = false;
let startupCompleted = 0, startupTotal = 0, startupPercent = 0, startupFailed = false;
let finishAt = 0, finalResult = null, onFinish = null;
const celebrationStart = 3.45, celebrationEnd = 7.70;
let cinematic = null, powerScene = null, lastDownCount = -1;
const finisherImpactAt = 1.83, finisherFallAt = 2.25;
const powerImpactAt = .91, powerSceneDuration = 1.52;
const signatures = {
  mrM: [
    { id: 'kang-breaker', name: 'KANG BREAKER', type: 'cross', intro: 'THE CHAMPION STEP', line: 'ONE SHOT. ALL POWER.', load: 'powerLoad', impact: 'powerImpact', sound: 'power', color: '#ffe2a0' },
    { id: 'skybreaker', name: 'SKYBREAKER', type: 'uppercut', intro: 'FROM THE GROUND UP', line: 'RISE. STRIKE. LIGHTS OUT.', load: 'uppercutLoad', impact: 'uppercutDrive', follow: 'uppercutFinish', sound: 'uppercut', color: '#c6b2ff' },
    { id: 'crown-cracker', name: 'CROWN CRACKER', type: 'headbutt', intro: 'TOO CLOSE TO ESCAPE', line: 'THE CROWN HITS DIFFERENT.', load: 'headbuttLoad', impact: 'headbuttImpact', sound: 'headbutt', color: '#fff4d6' }
  ],
  bigTank: [
    { id: 'concrete-elbow', name: 'CONCRETE ELBOW', type: 'elbow', intro: 'HEAVY FROM ABOVE', line: 'ALL WEIGHT. NO MERCY.', load: 'elbowLoad', impact: 'elbowImpact', sound: 'elbow', color: '#ffad8e' },
    { id: 'debt-collector', name: 'DEBT COLLECTOR', type: 'combo', intro: 'BODY. THEN HEAD.', line: 'THE SECOND SHOT COLLECTS.', load: 'bodyHookLoad', impact: 'powerImpact', setup: 'bodyHookImpact', sound: 'power', color: '#f4bc83' },
    { id: 'tank-express', name: 'TANK EXPRESS', type: 'ram', intro: 'CLEAR THE TRACKS', line: 'NOTHING STOPS THE TANK.', load: 'ramLoad', impact: 'ramImpact', sound: 'body', color: '#f7b9c5' }
  ]
};
const signatureBags = { mrM: [], bigTank: [] }, lastSignatures = { mrM: -1, bigTank: -1 };
function nextSignature(which) {
  if (!signatureBags[which].length) {
    const bag = [0, 1, 2];
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    if (bag[bag.length - 1] === lastSignatures[which]) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
    signatureBags[which] = bag;
  }
  const index = signatureBags[which].pop(); lastSignatures[which] = index;
  return signatures[which][index];
}
let hitStop = 0, shake = 0, hurtTint = 0, particles = [], rings = [], floaters = [], pendingImpacts = [];
let best = 0, thrown = 0, perfectDodges = 0, lastBlockedAt = -10;
let playerAttack = -10, enemyAttack = -10, playerHurt = -10, enemyHurt = -10;
let playerMove = 'jab', enemyMove = 'jab', enemyHurtMove = 'jab';
let enemyHurtPower = 1, enemyReactionDuration = .20;
let nextTaunt = 13, demoSpecialCount = 0, demoHeadbuttAt = -10;
const controlIds = ['left-punch', 'right-punch', 'uppercut', 'headbutt', 'power', 'block', 'dodge', 'duck'];
const moveNames = { jab: 'JAB', bodyJab: 'BODY SHOT', hook: 'HOOK', uppercut: 'UPPERCUT', headbutt: 'HEADBUTT', power: 'KANG BREAKER', elbow: 'ELBOW', body: 'BODY BLOW' };
let toastPriority = 0, pointerStarts = new Map();
let maximized = false, displayBusy = false, nativeFullscreenSeen = false;
let wantsMaximized = false, displayGeneration = 0;
let fallbackExplained = false, resumeAfterDisplayHelp = false, fightHeadroom = 146;
try { best = Math.min(20, Math.max(0, Number(localStorage.getItem('mr-m-best-v1')) || 0)); } catch {}

function loadImage(file) {
  const image = new Image();
  const ready = new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Unable to load ${file}`));
  });
  const url = new URL(`./assets/${file}`, import.meta.url);
  url.searchParams.set('v', '12');
  image.src = url.href;
  return { image, ready };
}
const mrM = loadImage('mr-m-sheet.png'), bigTank = loadImage('big-tank-sheet.png'), arena = loadImage('arena-bg.png');
const titleArt = loadImage('knockout-title.png');
const lobbyMrM = loadImage('mr-m-lobby.png'), lobbyBigTank = loadImage('big-tank-lobby.png');
const lobbyPortraits = Promise.all([lobbyMrM.ready, lobbyBigTank.ready]);
const fighterImages = { 'mr-m-sheet.png': mrM.image, 'big-tank-sheet.png': bigTank.image };
const fighterAssets = fetch(new URL('./assets/fighters.json?v=12', import.meta.url)).then(async response => {
  if (!response.ok) throw new Error('Fighter animation data is unavailable.');
  const data = await response.json();
  const files = new Set(['mrM', 'bigTank'].flatMap(which => data[which].frames.map(frame => frame.sheet || data[which].file)));
  await Promise.all([...files].map(async file => {
    if (!fighterImages[file]) fighterImages[file] = await loadImage(file).ready;
  }));
  return data;
});
let frames = null, specialFrames = null, victoryFrames = null, fullBodyFrames = null, advancedFrames = null;
const specialImages = {};
const fullBodyImages = {};
const advancedImages = {};
const advancedAssets = Promise.all(['advanced-fighters.json', 'cinematic-fighters.json', 'signature-tank.json', 'duck-body-fighters.json'].map(async file => {
  const response = await fetch(new URL(`./assets/${file}?v=12`, import.meta.url));
  if (!response.ok) throw new Error(`Fighter animation data is unavailable: ${file}`);
  return response.json();
})).then(async sources => {
  const data = {};
  for (const source of sources) for (const which of ['mrM', 'bigTank']) {
    if (!source[which]) continue;
    const entry = source[which];
    const poses = Object.fromEntries(Object.entries(entry.frames).map(([name, frame]) => [name, { ...frame, sheet: frame.sheet || entry.sheet }]));
    data[which] = { ...data[which], ...entry, sheet: data[which]?.sheet || entry.sheet, frames: { ...(data[which]?.frames || {}), ...poses } };
  }
  const files = new Set(['mrM', 'bigTank'].flatMap(which => [data[which].sheet, ...Object.values(data[which].frames).map(frame => frame.sheet).filter(Boolean)]).filter(Boolean));
  await Promise.all([...files].map(async file => { advancedImages[file] = await loadImage(file).ready; }));
  return data;
});
const fullBodyAssets = fetch(new URL('./assets/full-body-fighters.json?v=12', import.meta.url)).then(async response => {
  if (!response.ok) throw new Error('Full-body fighter animation data is unavailable.');
  const data = await response.json();
  const files = new Set(['mrM', 'bigTank'].flatMap(which => [data[which].sheet, ...Object.values(data[which].frames).map(frame => frame.sheet).filter(Boolean)]));
  await Promise.all([...files].map(async file => { fullBodyImages[file] = await loadImage(file).ready; }));
  return data;
});
const victoryImages = {};
const victoryAssets = fetch(new URL('./assets/victory-fighters.json?v=12', import.meta.url)).then(async response => {
  if (!response.ok) throw new Error('Victory animation data is unavailable.');
  const data = await response.json();
  const files = new Set(['mrM', 'bigTank'].flatMap(which => [data[which].sheet, ...Object.values(data[which].frames).map(frame => frame.sheet).filter(Boolean)]));
  await Promise.all([...files].map(async file => { victoryImages[file] = await loadImage(file).ready; }));
  return data;
});
const specialAssets = fetch(new URL('./assets/special-fighters.json?v=12', import.meta.url)).then(async response => {
  if (!response.ok) throw new Error('Special move animation data is unavailable.');
  const data = await response.json();
  await Promise.all(['mrM', 'bigTank'].map(async which => {
    const loaded = loadImage(data[which].sheet);
    specialImages[which] = await loaded.ready;
  }));
  return data;
});
const startupTasks = [mrM.ready, bigTank.ready, arena.ready,
  fighterAssets, specialAssets, victoryAssets, fullBodyAssets, advancedAssets, titleArt.ready, lobbyPortraits
];
startupTotal = startupTasks.length;
Promise.all(startupTasks.map(task => task.then(value => {
  startupCompleted++;
  updateBootProgress();
  return value;
}))).then(values => {
  frames = values[3]; specialFrames = values[4]; victoryFrames = values[5]; fullBodyFrames = values[6]; advancedFrames = values[7]; assetsReady = true;
  $('start').disabled = false; $('watch').disabled = false;
  $('start').textContent = 'STEP INTO THE RING';
  $('asset-status').textContent = 'THE RING IS YOURS.';
  updateBootProgress();
  resize();
}).catch(error => {
  startupFailed = true;
  $('boot-intro').dataset.state = 'error';
  $('boot-progress').setAttribute('aria-valuetext', `Startup interrupted at ${startupPercent} percent`);
  $('asset-status').textContent = 'The fighters could not load. Refresh to try again.';
  $('boot-status').textContent = 'The arena could not open. Refresh to try again.';
  console.warn('KNOCKOUT KANG assets:', error.message);
});

for (let i = 0; i < 20; i++) $('result-progress').append(document.createElement('i'));

function setMode(next) {
  mode = next; app.dataset.mode = next; app.dataset.sample = String(sample);
  $('intro').hidden = next !== 'ready';
  $('intro').inert = !bootDismissed;
  $('hud').hidden = next === 'ready' || next === 'finished';
  $('controls').hidden = !['running', 'countdown'].includes(next);
  $('fight-footer').hidden = !['running', 'countdown'].includes(next);
  $('fight-cue').hidden = next !== 'running';
  $('fight-band').hidden = next !== 'running';
  $('countdown').hidden = next !== 'countdown';
  $('pause').hidden = !['running', 'countdown', 'finishing'].includes(next);
  $('exit-demo').hidden = !sample || next === 'ready';
  $('pause-layer').hidden = next !== 'paused';
  $('result').hidden = next !== 'finished';
  $('celebration').hidden = true;
  $('knockdown-banner').hidden = true;
  $('down-count').hidden = true;
  $('power-banner').hidden = true;
  $('quit').textContent = sample ? 'Exit demo' : beforePause === 'finishing' ? 'Show fight result' : 'End this fight';
  for (const id of controlIds) $(id).disabled = next !== 'running' || sample || Boolean(engine.knockdownTarget) || Boolean(powerScene);
}

function updateBootProgress() {
  if (startupFailed || bootDismissed) return;
  // Asset groups occupy 90%; the visible logo presentation occupies the last 10%.
  // This is startup progress, not a simulated download or a byte-percentage claim.
  const presentation = Math.min(1, bootAge / (reducedMotion ? .1 : 2.5));
  const complete = assetsReady && presentation >= 1;
  const value = complete ? 100 : Math.min(99, Math.floor(90 * startupCompleted / Math.max(1, startupTotal) + 10 * presentation));
  startupPercent = Math.max(startupPercent, value);
  $('boot-progress').setAttribute('aria-valuenow', String(startupPercent));
  $('boot-progress').setAttribute('aria-valuetext', `${startupPercent} percent${complete ? ', ready to play' : ''}`);
  $('boot-percent').textContent = `${startupPercent}%`;
  $('boot-progress-fill').style.width = `${startupPercent}%`;
}

function updateBoot(dt) {
  if (bootDismissed || document.hidden) return;
  bootAge += dt;
  updateBootProgress();
  if (bootLeaving > 0) {
    bootLeaving = Math.max(0, bootLeaving - dt);
    if (bootLeaving <= 1e-8) {
      bootDismissed = true; $('boot-intro').hidden = true; $('intro').inert = false;
      if (!portrait) $('start').focus({ preventScroll: true });
    }
    return;
  }
  if (assetsReady && bootAge >= (reducedMotion ? .1 : 2.5)) {
    $('boot-status').textContent = 'READY TO PLAY.';
    enterLobby();
  }
}

function enterLobby() {
  if (!assetsReady || startupFailed || bootDismissed || bootLeaving > 0) return;
  // Enter automatically. Sound still unlocks from Play, Watch Demo, or audio controls.
  $('boot-intro').dataset.state = 'leaving';
  $('boot-intro').classList.add('is-leaving');
  bootLeaving = reducedMotion ? .01 : .45;
}

function resize() {
  width = Math.max(1, app.clientWidth); height = Math.max(1, app.clientHeight);
  dpr = Math.min(devicePixelRatio || 1, 3, Math.sqrt(8000000 / (width * height)));
  canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const bandStyle = getComputedStyle($('fight-band'));
  fightHeadroom = (parseFloat(bandStyle.top) || 104) + (parseFloat(bandStyle.height) || 30) + 12;
  const wasPortrait = portrait;
  const stageBox = $('lobby-stage')?.getBoundingClientRect?.(), appBox = app.getBoundingClientRect?.();
  lobbyStage = stageBox && stageBox.width > 1 && appBox ? { x: stageBox.left - appBox.left, y: stageBox.top - appBox.top, width: stageBox.width, height: stageBox.height } : null;
  portrait = height > width;
  app.dataset.portrait = String(portrait);
  $('rotate').hidden = !portrait;
  if (portrait && !wasPortrait && ['running', 'countdown', 'finishing'].includes(mode)) pauseFight('Rotate back to landscape, then continue.');
  lastFrame = performance.now();
}
new ResizeObserver(resize).observe(app);
function nativeFullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }

function syncViewport() {
  const visibleHeight = nativeFullscreenElement() ? innerHeight : (window.visualViewport?.height || innerHeight);
  document.documentElement.style.setProperty('--game-viewport-height', `${Math.round(visibleHeight)}px`);
  resize();
}
addEventListener('resize', syncViewport);
window.visualViewport?.addEventListener('resize', syncViewport);
screen.orientation?.addEventListener?.('change', syncViewport);
addEventListener('orientationchange', syncViewport);

function waitForNativeDisplay(wanted, operation) {
  // Old WebKit methods return void. Observe the actual state, with a bounded wait.
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      for (const name of ['fullscreenchange', 'webkitfullscreenchange']) document.removeEventListener(name, changed);
      for (const name of ['fullscreenerror', 'webkitfullscreenerror']) document.removeEventListener(name, finish);
      resolve(Boolean(nativeFullscreenElement()) === wanted);
    };
    const changed = () => { if (Boolean(nativeFullscreenElement()) === wanted) finish(); };
    const timer = setTimeout(finish, 1800);
    for (const name of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(name, changed);
    for (const name of ['fullscreenerror', 'webkitfullscreenerror']) document.addEventListener(name, finish);
    try {
      const result = operation();
      if (result?.then) result.then(finish, finish);
      changed();
    } catch { finish(); }
  });
}

function setMaximized(active) {
  maximized = active;
  app.classList.toggle('is-maximized', active);
  const label = active ? 'Restore game' : 'Maximize game';
  $('fullscreen').setAttribute('aria-pressed', String(active));
  $('fullscreen').setAttribute('aria-label', label); $('fullscreen').title = label;
  $('fullscreen').querySelector('use').setAttribute('href', active ? '#i-contract' : '#i-expand');
  syncViewport();
}

function explainExpandedView() {
  if (portrait || fallbackExplained) return;
  fallbackExplained = true;
  const embedded = window.self !== window.top;
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('display-title').textContent = 'EXPANDED GAME VIEW.';
  $('display-copy').textContent = appleMobile
    ? 'The game is expanded to all the space this browser allows. For a view without browser bars, open the game from your Home Screen.'
    : 'The game is expanded to the full available page. This browser has kept its own controls visible.';
  $('display-steps').hidden = !appleMobile;
  $('open-full-game').hidden = !embedded;
  $('open-full-game').href = new URL('./index.html', import.meta.url).href;
  openDisplayHelp();
}

function openDisplayHelp() {
  resumeAfterDisplayHelp = ['running', 'countdown', 'finishing'].includes(mode);
  if (resumeAfterDisplayHelp) pauseFight('Your fight is paused while you adjust the display.');
  $('display-help').hidden = false;
  $('display-close').focus({ preventScroll: true });
}

function closeDisplayHelp() {
  $('display-help').hidden = true;
  const shouldResume = resumeAfterDisplayHelp; resumeAfterDisplayHelp = false;
  if (shouldResume) resumeFight();
  $('fullscreen').focus({ preventScroll: true });
}

async function enterLandscape({ explainFallback = true } = {}) {
  if (displayBusy) return;
  wantsMaximized = true; const requestGeneration = ++displayGeneration, requestRun = generation;
  displayBusy = true; $('fullscreen').setAttribute('aria-busy', 'true');
  audio.unlock(); setMaximized(true);
  try {
    if (!nativeFullscreenElement()) {
      if (app.requestFullscreen && document.fullscreenEnabled !== false) {
        await waitForNativeDisplay(true, () => app.requestFullscreen({ navigationUI: 'hide' }));
      } else if ((app.webkitRequestFullscreen || app.webkitRequestFullScreen) && document.webkitFullscreenEnabled !== false) {
        const request = app.webkitRequestFullscreen || app.webkitRequestFullScreen;
        await waitForNativeDisplay(true, () => request.call(app));
      }
    }
  } catch { /* Expanded view remains usable when native fullscreen is unavailable. */ }
  if (requestGeneration !== displayGeneration || !wantsMaximized) return;
  try {
    if (nativeFullscreenElement() && screen.orientation?.lock) Promise.resolve(screen.orientation.lock('landscape')).then(() => {
      if (!wantsMaximized) { try { screen.orientation.unlock?.(); } catch {} }
    }).catch(() => {});
  } catch {}
  nativeFullscreenSeen = Boolean(nativeFullscreenElement());
  syncViewport();
  displayBusy = false; $('fullscreen').removeAttribute('aria-busy');
  if (portrait) $('rotate-note').textContent = 'Rotate your phone sideways. If it stays upright, turn off your phone’s portrait rotation lock.';
  else if (!nativeFullscreenSeen && explainFallback && requestRun === generation) explainExpandedView();
}

async function restoreDisplay() {
  if (displayBusy) return;
  wantsMaximized = false; ++displayGeneration;
  if (!$('display-help').hidden) closeDisplayHelp();
  displayBusy = true; $('fullscreen').setAttribute('aria-busy', 'true');
  try {
    if (nativeFullscreenElement()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
      if (exit) await waitForNativeDisplay(false, () => exit.call(document));
    }
    if (!nativeFullscreenElement()) { nativeFullscreenSeen = false; setMaximized(false); }
    else explainExitFailure();
  } catch {
    explainExitFailure();
  } finally {
    try { screen.orientation?.unlock?.(); } catch {}
    displayBusy = false; $('fullscreen').removeAttribute('aria-busy'); syncViewport();
  }
}

function explainExitFailure() {
  $('display-title').textContent = 'EXIT FULLSCREEN.';
  $('display-copy').textContent = 'This browser kept fullscreen active. Use its exit fullscreen control to restore the window.';
  $('display-steps').hidden = true; $('open-full-game').hidden = true;
  $('announcer').textContent = $('display-copy').textContent;
  openDisplayHelp();
}

function fullscreenChanged() {
  if (nativeFullscreenElement()) {
    nativeFullscreenSeen = true;
    // A delayed browser request must not override a more recent Restore action.
    if (!wantsMaximized) { if (!displayBusy) void restoreDisplay(); return; }
    setMaximized(true); if (!$('display-help').hidden) closeDisplayHelp();
  }
  else if (nativeFullscreenSeen) { nativeFullscreenSeen = false; setMaximized(false); try { screen.orientation?.unlock?.(); } catch {} }
  syncViewport();
}
document.addEventListener('fullscreenchange', fullscreenChanged);
document.addEventListener('webkitfullscreenchange', fullscreenChanged);

function releaseInputs() {
  engine.setBlock(false);
  pointerStarts.clear();
  for (const id of controlIds) $(id).classList.remove('pressed');
}

function startFight(isSample = false) {
  if (!assetsReady || portrait) return;
  bootDismissed = true; bootLeaving = 0; $('boot-intro').hidden = true;
  generation++; sample = isSample; thrown = 0; perfectDodges = 0;
  playerMove = enemyMove = enemyHurtMove = 'jab'; nextTaunt = 13; demoSpecialCount = 0; demoHeadbuttAt = -14;
  finalResult = null; particles = []; rings = []; floaters = []; pendingImpacts = [];
  cinematic = null; powerScene = null; lastDownCount = -1; delete app.dataset.cinematic; delete app.dataset.fullBodyPose;
  delete app.dataset.advancedPose; delete app.dataset.footworkPose;
  delete app.dataset.signature; delete app.dataset.recoveryStage;
  delete app.dataset.winner; delete app.dataset.victoryPose;
  enemyHurtPower = 1; enemyReactionDuration = .20;
  shake = 0; hurtTint = 0; hitStop = 0;
  playerAttack = enemyAttack = playerHurt = enemyHurt = lastBlockedAt = -10;
  toastUntil = 0; toastPriority = 0; $('toast').classList.remove('show');
  $('help-layer').hidden = true;
  $('display-help').hidden = true; resumeAfterDisplayHelp = false;
  engine.recoverySeed = sample ? 29 : Math.floor(Math.random() * 0x100000000);
  if (!sample) window.P4PPoints?.start();
  engine.start(); engine.pause(); engine.drainEvents();
  releaseInputs(); countdown = 1.95; beforePause = 'running';
  $('input-hint').textContent = sample ? 'DEMO FIGHT · WATCH THE COUNTERS' : 'DUCK + PUNCH = BODY SHOT';
  audio.start();
  if (matchMedia('(pointer: coarse)').matches && !maximized && (app.requestFullscreen || app.webkitRequestFullscreen || app.webkitRequestFullScreen) && document.fullscreenEnabled !== false) void enterLandscape({ explainFallback: false });
  setMode('countdown'); $('countdown').textContent = '3';
  refreshHUD(); lastFrame = performance.now();
  $('announcer').textContent = sample ? 'Demonstration fight. Use Exit Demo at any time to return to the lobby.' : 'Fight begins in three. U uppercut, H headbutt, F power punch, S duck. Punch while ducking to hit the body. You have three get-up chances.';
}

function pauseFight(message = 'The fight is paused. Your points are right where you left them.') {
  if (!['running', 'countdown', 'finishing'].includes(mode)) return;
  beforePause = mode;
  engine.pause(); engine.drainEvents(); releaseInputs(); audio.pause();
  $('pause-message').textContent = message; setMode('paused');
  if (!portrait) $('resume').focus({ preventScroll: true });
}

function resumeFight() {
  if (mode !== 'paused' || portrait || document.hidden) return;
  if (beforePause === 'running') engine.resume();
  engine.drainEvents(); audio.resume(); setMode(beforePause); lastFrame = performance.now();
}

function toast(text, kind = '', duration = .7, priority = 0) {
  if (clock < toastUntil && priority < toastPriority) return;
  toastPriority = priority;
  $('toast').textContent = text; $('toast').dataset.kind = kind;
  $('toast').classList.add('show'); toastUntil = clock + duration;
}

function punch(side) {
  if (!canFightInput()) return;
  audio.unlock();
  const accepted = engine.punch(side);
  if (!accepted && engine.player.stamina < CONFIG.repeatPunchCost) toast('CATCH YOUR BREATH', 'danger', .55, 1);
  else if (!accepted && engine.player.blocking) toast('RELEASE BLOCK TO PUNCH', '', .5, 0);
  consumeEvents(); refreshHUD();
}

function special(move) {
  if (!canFightInput()) return;
  audio.unlock();
  const p = engine.player;
  const cost = CONFIG[`${move}Cost`];
  const cooldown = p[`${move}Cooldown`];
  const accepted = move === 'power' ? engine.powerPunch() : engine[move]();
  if (!accepted && cooldown > .01) toast(`${moveNames[move]} READY IN ${cooldown.toFixed(1)}s`, '', .6, 1);
  else if (!accepted && p.stamina < cost) toast('NEED MORE STAMINA', 'danger', .55, 1);
  else if (!accepted && p.blocking) toast('RELEASE BLOCK TO ATTACK', '', .5, 0);
  consumeEvents(); refreshHUD();
}

function dodge(direction) {
  if (!canFightInput()) return;
  audio.unlock();
  // The button handles direction; swipes and A/D give direct directional control.
  if (!engine.dodge(direction || engine.opponent.dodgeDirection)) {
    if (engine.player.stamina < CONFIG.dodgeCost) toast('NEED MORE STAMINA', 'danger', .5, 1);
  }
  $('block').classList.remove('pressed');
  consumeEvents(); refreshHUD();
}

function block(held) {
  if (held && !canFightInput()) return;
  if (held) audio.unlock();
  engine.setBlock(held);
  $('block').classList.toggle('pressed', engine.player.blocking);
  consumeEvents();
}

function canFightInput() {
  return mode === 'running' && !portrait && !sample && !engine.knockdownTarget && engine.opponent.phase !== 'knockdown' && !powerScene;
}

function duck() {
  if (!canFightInput()) return;
  audio.unlock();
  if (!engine.duck() && engine.player.stamina < CONFIG.duckCost) toast('NEED MORE STAMINA', 'danger', .5, 1);
  $('block').classList.remove('pressed'); consumeEvents(); refreshHUD();
}

function rise() {
  // Retained for integrations from V6. Recoveries now follow the referee count.
  return false;
}

function refreshHUD() {
  const p = engine.player, o = engine.opponent;
  const down = Boolean(engine.knockdownTarget) || o.phase === 'knockdown';
  const inCutscene = down || Boolean(powerScene);
  $('player-health').style.width = `${Math.max(0, Math.min(100, p.health / (p.maxHealth || CONFIG.maxHealth) * 100))}%`;
  $('enemy-health').style.width = `${Math.max(0, Math.min(100, o.health / (o.maxHealth || 100) * 100))}%`;
  $('player-health-text').textContent = `${Math.ceil(p.health)} / ${p.maxHealth || CONFIG.maxHealth}`;
  $('enemy-health-text').textContent = Math.ceil(o.health);
  $('lives').textContent = `${Math.max(0, 3 - (engine.playerGetups || 0))} GET-UPS`;
  $('stamina').style.width = `${p.stamina}%`;
  $('stamina').style.background = p.stamina < 20 ? '#f38b71' : '#b18df0';
  $('stamina-value').textContent = Math.floor(p.stamina);
  $('guard').style.width = `${p.guard}%`; $('guard-value').textContent = Math.floor(p.guard);
  $('guard').style.background = p.guard < 25 ? '#ed9a70' : '#6abef1';
  $('points').textContent = String(engine.points).padStart(2, '0');
  $('hits').textContent = engine.hits;
  $('clock').textContent = formatTime(Math.ceil(engine.timeLeft));
  $('difficulty').textContent = ['READ HIS HANDS', 'PRESSURE RISING', 'HEAVY COMBINATIONS', 'NO ROOM FOR MISTAKES'][engine.difficulty];
  $('enemy-mood').textContent = down ? `DOWN · ${Math.ceil(engine.knockdownRemaining)}s` : o.phase === 'guard' ? 'GUARD UP' : o.phase === 'windup' ? `${moveNames[o.attackType] || o.attackType.toUpperCase()} · ${o.comboIndex}/${o.comboTotal}` : o.phase === 'attack' ? 'INCOMING' : 'OPEN FOR COUNTERS';
  const remainder = engine.hits === 100 ? 5 : engine.hits % 5;
  [...$('hit-ticks').children].forEach((el, i) => el.classList.toggle('filled', i < remainder));
  $('block').classList.toggle('pressed', p.blocking);
  $('dodge').style.opacity = mode === 'running' && p.dodgeCooldown > .02 ? '.56' : '';
  $('duck').style.opacity = mode === 'running' && p.duckCooldown > .02 ? '.56' : '';
  $('duck').classList.toggle('pressed', Boolean(p.ducking));
  const bodyMode = Boolean(p.ducking);
  for (const [id, side] of [['left-punch', 'LEFT'], ['right-punch', 'RIGHT']]) {
    $(`${id}-label`).textContent = bodyMode ? `${side} BODY` : `${side} PUNCH`;
    $(id).setAttribute('aria-label', bodyMode ? `${side.toLowerCase()} body punch` : `${side.toLowerCase()} punch`);
    $(id).classList.toggle('body-ready', bodyMode);
  }
  app.dataset.playerMove = p.attackRemaining > 0 ? p.attackType : 'guard';
  app.dataset.opponentMove = ['windup', 'attack'].includes(o.phase) ? o.attackType : o.phase;
  for (const id of controlIds) $(id).disabled = mode !== 'running' || sample || inCutscene;
  for (const move of ['uppercut', 'headbutt', 'power']) {
    const remaining = p[`${move}Cooldown`] || 0;
    const cost = CONFIG[`${move}Cost`];
    const unavailable = bodyMode || remaining > .02 || p.stamina < cost;
    $(move).classList.toggle('recharging', unavailable);
    $(move).setAttribute('aria-disabled', String(unavailable || mode !== 'running' || sample || inCutscene));
    $(move).style.setProperty('--cooldown', `${Math.min(100, remaining / (CONFIG[`${move}Cooldown`] || 1) * 100)}%`);
    $(`${move}-status`).textContent = bodyMode ? 'RISE FIRST' : remaining > .02 ? `${remaining.toFixed(1)}s` : p.stamina < cost ? 'LOW STAMINA' : move === 'uppercut' ? `${cost} STAMINA` : 'READY';
  }
  if (mode !== 'running') return;
  $('controls').hidden = inCutscene;
  $('fight-footer').hidden = inCutscene;
  $('fight-band').hidden = inCutscene;
  $('hud').hidden = inCutscene;
  $('knockdown-banner').hidden = !down;
  $('power-banner').hidden = !powerScene;
  $('down-count').hidden = !down || !(engine.countValue > 0);
  if (powerScene) {
    $('power-title').textContent = 'KANG BREAKER';
    $('power-copy').textContent = powerScene.outcome === 'landed' ? 'ONE SHOT. ALL POWER.' : powerScene.outcome === 'blocked' ? 'GUARD CAUGHT IT.' : 'HE READ THAT ONE.';
  }
  if (down) {
    const age = clock - (cinematic?.at ?? clock);
    const playerDown = engine.knockdownTarget === 'player';
    const counting = engine.countValue > 0, rising = engine.knockdownStage === 'rising';
    const signature = cinematic?.signature;
    $('knockdown-title').textContent = rising ? engine.recoveryStage === 'sit-up' ? 'NOT DONE YET.' : engine.recoveryStage === 'head-shake' ? 'SHAKE IT OFF.' : 'BACK ON HIS FEET.' : counting ? engine.countValue === 10 ? 'TEN. KNOCKOUT.' : playerDown ? 'MR. M IS DOWN.' : 'BIG TANK IS DOWN.' : age < .8 ? signature?.intro || 'THE FINISHING HAND' : age < finisherFallAt ? signature?.name || 'KNOCKOUT KANG' : 'DOWN HE GOES.';
    $('knockdown-copy').textContent = counting ? engine.terminalDown ? `${engine.points} / 20 POINTS · THE FINAL COUNT` : `${engine.points} / 20 POINTS KEPT · ${playerDown ? `COMEBACK ${engine.playerKnockdownCount} OF 3` : 'THE FIGHT ISN’T OVER'}` : signature?.line || 'THE COUNT STARTS ON THE MAT';
    const count = Math.max(1, Math.min(10, engine.countValue || 1));
    $('down-seconds').textContent = String(count);
    $('down-label').textContent = 'REFEREE COUNT';
    $('down-count').dataset.target = playerDown ? 'player' : 'opponent';
    $('down-count').dataset.number = String(count);
    return;
  }
  if (powerScene) return;
  const cue = $('fight-cue');
  if (o.phase === 'recovery' || o.counterWindow > 0) {
    cue.dataset.type = 'open'; $('cue-type').textContent = o.counterWindow > 0 ? o.counterSource === 'headbutt' ? 'GUARD BROKEN' : 'PERFECT DODGE' : 'GUARD DOWN';
    $('cue-text').textContent = 'OPEN. GO TO WORK.';
    $('cue-meter').style.width = `${Math.max(0, 120 * (o.window / (o.phaseDuration || 1)))}px`;
  } else if (o.phase === 'windup') {
    cue.dataset.type = 'warning';
    $('cue-type').textContent = `${o.attackSide.toUpperCase()} ${moveNames[o.attackType] || o.attackType.toUpperCase()}${o.comboTotal > 1 ? ' · COMBO' : ''}`;
    $('cue-text').textContent = o.windup < .2 ? 'DODGE NOW!' : o.attackType === 'body' ? 'PROTECT YOUR STAMINA' : o.attackType === 'elbow' ? 'WATCH THE ELBOW' : 'WATCH HIS HANDS';
    $('cue-meter').style.width = `${120 * o.phaseProgress}px`;
  } else if (o.phase === 'attack') {
    cue.dataset.type = 'warning'; $('cue-type').textContent = 'INCOMING'; $('cue-text').textContent = 'STAY SHARP.'; $('cue-meter').style.width = '120px';
  } else {
    cue.dataset.type = 'guard'; $('cue-type').textContent = p.stamina < 30 ? 'RECOVER YOUR STAMINA' : 'GUARD UP';
    $('cue-text').textContent = p.stamina < 30 ? 'BREATHE.' : 'MAKE HIM MISS.'; $('cue-meter').style.width = '0';
  }
}

function formatTime(seconds) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }

function layout() {
  // A closer phone camera crops the thighs instead of shrinking the fighters.
  const baseY = height * (mode !== 'ready' && height <= 600 ? 1.16 : 1.04);
  // The HUD owns a fixed strip. Even the tallest animation stays below it.
  const idleScale = Math.min(height * (height <= 600 ? .82 : .90) / 512, width * .50 / 512);
  const scale = mode === 'ready' ? idleScale : Math.min(idleScale, Math.max(.1, (baseY - fightHeadroom) / 508));
  if (mode === 'ready') return { scale: scale * .96, baseY, left: width * .20 - 210 * scale, right: width * .80 - 290 * scale };
  return { scale, baseY, left: width * .5 - 390 * scale, right: width * .5 - 120 * scale };
}

function contact(target, move = 'jab') {
  const l = layout();
  if (target === 'enemy' && move === 'bodyJab') {
    const placement = crouchPlacement(l);
    const pose = engine.player.punchSide === 'left' ? 'duckBodyLeft' : 'duckBodyRight';
    const g = advancedGeometry('mrM', pose, placement.height);
    if (g?.frame.contact) return {
      x: placement.x + (g.frame.contact[0] - g.anchorX) * g.scale,
      y: placement.y + (g.frame.contact[1] - g.anchorY) * g.scale
    };
  }
  return target === 'enemy' ? { x: l.right + 225 * l.scale, y: l.baseY - (move === 'bodyJab' ? 255 : move === 'headbutt' ? 435 : 410) * l.scale } : { x: l.left + 245 * l.scale, y: l.baseY - (move === 'body' ? 265 : 405) * l.scale };
}

function crouchPlacement(l) {
  // Keep the planted boots at one shared root through duck, load, left, and right.
  // The shorter rear-hand extension meets the near abdomen; the lead hand reaches
  // slightly farther across the torso. Neither strike reaches the hip or passes it.
  const height = 720 * l.scale;
  const g = advancedGeometry('mrM', 'duckBodyRight', height);
  const x = l.right + 225 * l.scale, y = l.baseY - 255 * l.scale;
  return g?.frame.contact ? {
    x: x - (g.frame.contact[0] - g.anchorX) * g.scale,
    y: y - (g.frame.contact[1] - g.anchorY) * g.scale, height
  } : { x: l.left + 235 * l.scale, y: l.baseY + 212 * l.scale, height };
}

function impact(target, color, strength = 1, blocked = false, move = 'jab') {
  const point = contact(target, move);
  if (!reducedMotion) {
    shake = Math.max(shake, .18 * strength);
    hitStop = Math.max(hitStop, blocked ? .014 : Math.min(.06, .026 * strength));
    rings.push({ ...point, life: .23, max: .23, color, blocked });
    for (let i = 0; i < 18 * strength; i++) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = (50 + Math.random() * 190) * (height / 700);
      particles.push({ ...point, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity - (move === 'uppercut' ? 145 : 40), life: .23 + Math.random() * .20, max: .43, size: 1.2 + Math.random() * 2.3, color: i % 4 ? color : '#f5eaff' });
    }
  }
}

function landedImpact(event) {
  enemyHurt = clock; enemyHurtMove = event.attackType || 'jab';
  enemyHurtPower = event.power || 1;
  enemyReactionDuration = event.reactionDuration || .20;
  const heavy = ['uppercut', 'headbutt', 'power'].includes(event.attackType);
  if (event.hits < 100 && !finalResult) audio.play(heavy ? event.attackType : event.attackType === 'bodyJab' ? 'body' : 'hit');
  if (!finalResult && (event.hits % 4 === 0 || heavy)) audio.voice?.('tank', 'hurt');
  impact('enemy', heavy ? '#edb9ff' : event.counter ? '#e5bdff' : '#ffdfa0', event.attackType === 'headbutt' ? 2.15 : heavy ? 1.9 : event.counter ? 1.55 : 1.25, false, event.attackType);
  if (heavy) toast(`${moveNames[event.attackType]} LANDED`, '', .5, 1);
}

function guardBreakImpact() {
  enemyHurt = clock; enemyHurtMove = 'headbutt'; enemyHurtPower = 1.2; enemyReactionDuration = .32; lastBlockedAt = -10;
  if (!finalResult) audio.play('headbutt');
  impact('enemy', '#e1aeff', 1.55, false, 'headbutt');
  toast('GUARD BROKEN · FOLLOW UP!', '', .65, 3);
}

function consumeEvents() {
  const events = engine.drainEvents();
  const knocksTankDown = events.some(event => event.type === 'knockdown' || (event.type === 'finish' && event.reason === 'win'));
  const powerUsed = events.some(event => event.type === 'punch' && event.attackType === 'power');
  if (powerUsed && !knocksTankDown) {
    const hit = events.find(event => event.type === 'landed' && event.attackType === 'power');
    const outcome = hit ? 'landed' : events.some(event => event.type === 'blocked' && event.attackType === 'power') ? 'blocked' : 'whiff';
    powerScene = { at: clock, outcome, hit, impactPlayed: false };
    releaseInputs(); pendingImpacts = []; particles = []; rings = []; hitStop = 0;
    audio.play('powerCharge');
  }
  for (const event of events) {
    if (event.type === 'punch') {
      thrown++; playerAttack = clock; playerMove = event.attackType || 'jab';
      if (!['jab', 'bodyJab'].includes(playerMove) || thrown % 3 === 1) audio.voice?.('mrM', 'effort');
    }
    if (event.type === 'landed') {
      if (knocksTankDown || event.attackType === 'power') continue; // Score once; present the impact at the contact frame.
      const heavy = ['uppercut', 'headbutt'].includes(event.attackType);
      if (heavy || event.attackType === 'bodyJab') pendingImpacts.push({ at: clock + (event.attackType === 'uppercut' ? .20 : event.attackType === 'bodyJab' ? .065 : .10), event });
      else landedImpact(event);
    }
    if (event.type === 'blocked') {
      if (event.attackType === 'power') continue;
      // The guard-breaking headbutt gets one impact at its contact pose below.
      if (!(event.by === 'opponent' && event.attackType === 'headbutt')) {
        audio.play('block');
        if (event.by === 'opponent') { lastBlockedAt = clock; impact('enemy', '#bcb6d6', .5, true, event.attackType); }
        else impact('player', '#94d9ff', .6, true);
      }
    }
    if (event.type === 'whiff' && event.attackType !== 'power') audio.play('dodge');
    if (event.type === 'dodge') audio.play('dodge');
    if (event.type === 'duck') audio.play('duck');
    if (event.type === 'duckSuccess') toast('CLEAN DUCK. STAY READY.', '', .65, 2);
    if (event.type === 'enemyAttack') { enemyAttack = clock; enemyMove = event.attackType || 'jab'; audio.voice?.('tank', 'effort'); }
    if (event.type === 'damage') {
      playerHurt = clock;
      if (!event.blocked) {
        if (event.health > 0) audio.play(['elbow', 'body'].includes(event.attackType) ? event.attackType : 'enemyHit');
        audio.voice?.('mrM', 'hurt');
        enemyMove = event.attackType || 'jab';
        hurtTint = .24; impact('player', '#ffa295', event.attackType === 'elbow' ? 1.55 : 1.25, false, event.attackType);
        if (event.attackType === 'body') toast('BODY SHOT · STAMINA HIT', 'danger', .62, 1);
      }
    }
    if (event.type === 'perfectDodge') { perfectDodges++; toast('PERFECT DODGE · COUNTER!', '', .72, 2); }
    if (event.type === 'guardBreak') {
      if (event.target === 'opponent') pendingImpacts.push({ at: clock + .10, guardBreak: true });
      else toast('YOUR GUARD IS BROKEN!', 'danger', .85, 3);
    }
    if (event.type === 'score') {
      if (!sample) window.P4PPoints?.points(event.points);
      floaters.push({ x: width * .5, y: $('controls').offsetTop - 18, life: .75, text: '+1 POINT', color: '#ffdd8f' });
      if (!reducedMotion) $('points').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }], { duration: 190 });
      $('announcer').textContent = `${event.points} of 20 points. ${event.hits} clean hits landed.`;
    }
    if (event.type === 'difficulty') { toast(['', 'BIG TANK IS WAKING UP', 'THE COMBINATIONS GET MEANER', 'FINAL FIVE. STAY DISCIPLINED.'][event.difficulty], 'danger', 1, 3); audio.voice?.('tank', 'taunt'); }
    if (event.type === 'knockdown' || event.type === 'playerKnockdown') {
      const target = event.type === 'knockdown' ? 'bigTank' : 'mrM';
      releaseInputs(); pendingImpacts = []; particles = []; rings = []; floaters = []; hitStop = 0; powerScene = null; lastDownCount = -1;
      audio.beginKnockdown();
      const signature = nextSignature(target === 'bigTank' ? 'mrM' : 'bigTank');
      cinematic = { target, terminal: false, finalDown: Boolean(event.terminal), signature, at: clock, impactPlayed: false, duration: event.duration, isPower: powerUsed };
      app.dataset.signature = signature.id;
      $('announcer').textContent = event.terminal ? `${target === 'mrM' ? 'Mr. M' : 'Big Tank'} is falling. This is the final ten-count.` : target === 'bigTank' ? 'Big Tank is falling. The count starts when he reaches the mat.' : `Mr. M is falling. Get ready for comeback ${engine.playerKnockdownCount} of three.`;
    }
    if (event.type === 'knockdownCountStart') {
      lastDownCount = -1;
      $('announcer').textContent = `${event.target === 'player' ? 'Mr. M' : 'Big Tank'} is down. The referee counts from one to ten.`;
    }
    if (event.type === 'getup' || event.type === 'playerGetup') {
      cinematic = null; delete app.dataset.cinematic; delete app.dataset.fullBodyPose; delete app.dataset.signature; delete app.dataset.recoveryStage; delete app.dataset.recoveryPose;
      lastBlockedAt = enemyHurt = -10;
      playerHurt = -10; lastDownCount = -1;
      toast(event.type === 'playerGetup' ? 'BACK UP. MAKE IT COUNT.' : 'HE’S BACK UP. GO TO WORK.', '', .95, 3);
      $('announcer').textContent = `${event.type === 'playerGetup' ? 'Mr. M' : 'Big Tank'} is back up. ${event.points} points kept.`;
    }
    if (event.type === 'finish') {
      pendingImpacts = []; powerScene = null;
      const hasWinner = event.reason === 'win' || event.reason === 'knockout';
      releaseInputs(); audio.finish(event.reason, { celebrate: hasWinner, voice: false });
      const alreadyDown = Boolean(event.countedOut);
      const cinematicAt = alreadyDown ? clock - (celebrationStart - .35) : clock;
      cinematic = hasWinner ? { ...cinematic, target: event.reason === 'win' ? 'bigTank' : 'mrM', terminal: true, at: cinematicAt, impactPlayed: alreadyDown, countedOut: alreadyDown, isPower: powerUsed } : null;
      if (!hasWinner) audio.play('bell');
      finalResult = Object.freeze({ ...event, score: event.points, maxPoints: 20, maxHits: 100, elapsed: engine.elapsed, totalElapsed: engine.totalElapsed, knockdowns: engine.knockdownCount, accuracy: thrown ? Math.round(engine.hits / thrown * 100) : 0, perfectDodges, demo: true, sample });
      finishAt = cinematicAt;
      app.dataset.winner = event.reason === 'win' ? 'mrM' : event.reason === 'knockout' ? 'bigTank' : '';
      $('winner-name').textContent = event.reason === 'win' ? 'MR. M OWNS THE RING.' : 'BIG TANK TAKES THE WIN.';
      $('winner-copy').textContent = event.reason === 'win' ? 'THE CHAMPION SHUFFLE' : 'THE BIG TANK BOUNCE';
      setMode('finishing'); $('fight-cue').hidden = true;
      if (!sample && event.points > best) {
        best = event.points;
        try { localStorage.setItem('mr-m-best-v1', String(best)); } catch {}
      }
      const thisRun = generation;
      if (!sample) window.P4PPoints?.end(event.points);
      window.dispatchEvent(new CustomEvent('mr-m:finish', { detail: finalResult }));
      if (thisRun === generation && typeof onFinish === 'function') {
        try { onFinish(finalResult); } catch (error) { console.error('KNOCKOUT KANG finish callback:', error); }
      }
    }
  }
}

function showResult() {
  if (!finalResult) return;
  cinematic = null; powerScene = null; delete app.dataset.cinematic; delete app.dataset.signature; delete app.dataset.recoveryStage;
  audio.endCelebration();
  const result = finalResult, won = result.reason === 'win';
  setMode('finished'); $('toast').classList.remove('show');
  $('result-label').textContent = sample ? 'DEMONSTRATION COMPLETE' : won ? 'MR. M OWNS THE RING' : result.reason === 'time' ? 'FINAL BELL' : result.reason === 'skip' ? 'FIGHT ENDED' : 'BIG TANK GOT YOU';
  $('result-title').textContent = won ? 'KNOCKOUT KANG.' : result.reason === 'knockout' ? 'DOWN. NOT DONE.' : 'POINTS ON THE BOARD.';
  $('result-copy').textContent = sample ? 'That is the timing. Your turn to throw hands.' : won ? '100 clean hits. All 20 points. Big Tank is out.' : result.reason === 'knockout' ? 'Your earned points stay. Read his windup, dodge, then counter.' : result.reason === 'time' ? 'Time is up. Your clean hits still count.' : 'The fight ended with the points you earned.';
  $('result-score').textContent = result.points;
  $('result-hits').textContent = result.hits;
  $('result-accuracy').textContent = `${result.accuracy}%`;
  $('result-time').textContent = formatTime(result.totalElapsed ?? result.elapsed);
  [...$('result-progress').children].forEach((el, i) => el.classList.toggle('filled', i < result.points));
  $('replay').textContent = sample ? 'MY TURN' : 'RUN IT BACK';
  $('announcer').textContent = `${won ? 'You win.' : 'Fight ended.'} ${result.points} points from ${result.hits} landed hits.`;
}

function returnToMenu() {
  generation++; engine.pause(); releaseInputs(); engine.drainEvents(); audio.endCelebration(); audio.pause();
  sample = false; countdown = 0; beforePause = 'running';
  shake = 0; hurtTint = 0; hitStop = 0;
  particles = []; rings = []; floaters = []; pendingImpacts = []; finalResult = null;
  cinematic = null; powerScene = null; lastDownCount = -1; delete app.dataset.cinematic; delete app.dataset.fullBodyPose;
  delete app.dataset.winner; delete app.dataset.victoryPose; delete app.dataset.signature; delete app.dataset.recoveryStage;
  delete app.dataset.advancedPose; delete app.dataset.footworkPose; delete app.dataset.recoveryPose;
  $('help-layer').hidden = true; $('display-help').hidden = true; resumeAfterDisplayHelp = false;
  $('toast').classList.remove('show'); toastUntil = 0; toastPriority = 0;
  $('best').textContent = `BEST ${best} / 20`;
  setMode('ready');
  $(portrait ? 'rotate-button' : 'start').focus({ preventScroll: true });
}

function exitDemo() {
  if (!sample || mode === 'ready') return false;
  returnToMenu();
  $('announcer').textContent = 'Demo exited. Back in the lobby.';
  return true;
}

function demonstration() {
  const p = engine.player, o = engine.opponent;
  if (engine.knockdownTarget) return;
  if (o.phase === 'guard' && engine.elapsed - demoHeadbuttAt >= 14 && p.stamina >= 70 && p.punchCooldown <= 1e-8 && p.headbuttCooldown <= 1e-8 && !p.dodging) {
    engine.setBlock(false);
    if (engine.headbutt()) { demoHeadbuttAt = engine.elapsed; return; }
  }
  if (o.phase === 'windup') {
    if (o.windup <= .12 && p.dodgeCooldown <= 1e-8 && p.stamina >= CONFIG.dodgeCost) { engine.setBlock(false); engine.dodge(o.dodgeDirection); }
    else if (o.windup <= .18 && !p.dodging && (p.dodgeCooldown > .12 || p.stamina < CONFIG.dodgeCost)) engine.setBlock(true);
    else engine.setBlock(false);
  } else if (o.phase === 'attack') {
    if (!p.dodging && !o.counterWindow) engine.setBlock(true);
  } else {
    engine.setBlock(false);
    if (o.phase === 'recovery' && p.stamina >= 23 && p.punchCooldown <= 1e-8 && !p.dodging) {
      if (engine.hits >= 10 && engine.hits % 19 < 2 && p.powerCooldown <= 1e-8 && p.stamina >= 58 && engine.powerPunch()) return;
      if (engine.hits >= demoSpecialCount && p.uppercutCooldown <= 1e-8 && p.stamina >= 43 && o.window > .3 && engine.uppercut()) demoSpecialCount = engine.hits + 9;
      else engine.punch(p.punchSide === 'left' ? 'right' : 'left');
    }
  }
}

function drawCover(image, overscan = 1.025) {
  const ratio = Math.max(width / image.naturalWidth, height / image.naturalHeight) * overscan;
  const w = image.naturalWidth * ratio, h = image.naturalHeight * ratio;
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}

function drawFighter(which, pose, x, y, scale, { tilt = 0, alpha = 1, glow = '' } = {}) {
  if (!frames) return;
  const isVictory = typeof pose === 'string' && victoryFrames?.[which]?.frames[pose];
  const isSpecial = typeof pose === 'string' && specialFrames?.[which]?.frames[pose];
  const data = isVictory ? victoryFrames[which] : isSpecial ? specialFrames[which] : frames[which];
  const f = data.frames[isVictory || isSpecial ? pose : typeof pose === 'number' ? pose : 0];
  const sheet = isVictory ? victoryImages[f.sheet || data.sheet] : isSpecial ? specialImages[which] : fighterImages[f.sheet || data.file];
  const artScale = f.renderScale || data.renderScale || (isVictory || isSpecial ? 512 / (data.frameWidth || 512) : 1);
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.translate(x + 256 * scale, y); ctx.rotate(tilt);
  if (glow && !reducedMotion) { ctx.shadowColor = glow; ctx.shadowBlur = 16 * Math.min(scale, 1); }
  ctx.drawImage(sheet, f.x, f.y, f.width, f.height, ((f.offsetX || 0) * artScale - 256) * scale, -(f.baseline ?? data.baseline) * artScale * scale, f.width * artScale * scale, f.height * artScale * scale);
  ctx.restore();
}

function drawFullBody(which, pose, centerX, floorY, standingHeight, { tilt = 0, alpha = 1 } = {}) {
  const data = fullBodyFrames?.[which], f = data?.frames[pose];
  if (!f) return;
  const [left, top, right, bottom] = f.bounds;
  const sourceWidth = right - left, sourceHeight = bottom - top;
  const scale = standingHeight / data.standingHeight * (f.nativeScaleToStanding || 1);
  const w = sourceWidth * scale, h = sourceHeight * scale;
  // Ground visible anatomy, not a transparent corner of the rotated rectangle.
  // Prone poses use the torso contact plane; foreground boots can project below it.
  const cx = (left + right) / 2, cy = (top + bottom) / 2;
  const cos = Math.cos(tilt), sin = Math.sin(tilt);
  const hull = f.visibleHull || [[left, top], [right, top], [right, bottom], [left, bottom]];
  const visible = hull.map(([px, py]) => ({ x: ((px - cx) * cos - (py - cy) * sin) * scale, y: ((px - cx) * sin + (py - cy) * cos) * scale }));
  const minX = Math.min(...visible.map(p => p.x)), maxX = Math.max(...visible.map(p => p.x));
  const minY = Math.min(...visible.map(p => p.y)), maxY = Math.max(...visible.map(p => p.y));
  const x = Math.max(12 - minX, Math.min(width - 12 - maxX, centerX));
  const contacts = f.supportPoints || [f.groundContact || [cx, bottom]];
  const support = contacts.reduce((best, point) => {
    const y = ((point[0] - cx) * sin + (point[1] - cy) * cos) * scale;
    return !best || y > best.y ? { point, y } : best;
  }, null);
  const y = Math.min(height - 12 - maxY, floorY - support.y);
  const shadow = f.groundShadow;
  const shadowPoint = shadow?.center || support.point;
  const sx = x + ((shadowPoint[0] - cx) * cos - (shadowPoint[1] - cy) * sin) * scale;
  const sy = y + ((shadowPoint[0] - cx) * sin + (shadowPoint[1] - cy) * cos) * scale;
  const radiusX = shadow ? shadow.radiusX * scale : w * (pose === 'fall' ? .28 : .33);
  const radiusY = shadow ? shadow.radiusY * scale : Math.max(3, standingHeight * .026);
  ctx.save(); ctx.globalAlpha = alpha * .60; ctx.fillStyle = '#030109';
  ctx.beginPath(); ctx.ellipse(sx, sy, radiusX, radiusY, shadow?.angle || 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.translate(x, y); ctx.rotate(tilt);
  ctx.drawImage(fullBodyImages[f.sheet || data.sheet], f.x + left, f.y + top, sourceWidth, sourceHeight, -w / 2, -h / 2, w, h);
  ctx.restore();
  app.dataset.fullBodyPose = `${which}:${pose}`;
  app.dataset.fullBodyBounds = [x + minX, y + minY, maxX - minX, maxY - minY].map(n => n.toFixed(1)).join(',');
  app.dataset.groundContact = [x + ((support.point[0] - cx) * cos - (support.point[1] - cy) * sin) * scale, y + support.y, floorY].map(n => n.toFixed(1)).join(',');
}

function smooth(value) { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); }
function mix(a, b, t) { return a + (b - a) * t; }

function advancedGeometry(which, pose, standingHeight) {
  const data = advancedFrames?.[which], frame = data?.frames[pose];
  if (!frame) return null;
  const [left, top, right, bottom] = frame.bounds;
  const scale = standingHeight / data.standingHeight * (frame.nativeScaleToStanding || 1);
  return { data, frame, left, top, right, bottom, scale,
    anchorX: frame.anchorX ?? (left + right) / 2, anchorY: frame.anchorY ?? bottom };
}

function drawAdvanced(which, pose, rootX, groundY, standingHeight, { tilt = 0, alpha = 1 } = {}) {
  const g = advancedGeometry(which, pose, standingHeight);
  if (!g) { drawFullBody(which, 'stand', rootX, groundY, standingHeight, { tilt, alpha }); return; }
  const { data, frame: f, left, top, right, bottom, scale, anchorX, anchorY } = g;
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(rootX, groundY); ctx.rotate(tilt);
  ctx.drawImage(advancedImages[f.sheet || data.sheet], f.x + left, f.y + top, right - left, bottom - top,
    (left - anchorX) * scale, (top - anchorY) * scale, (right - left) * scale, (bottom - top) * scale);
  ctx.restore(); app.dataset.advancedPose = `${which}:${pose}`;
}

function drawSpeedLines(cx, cy, time, strength = 1) {
  if (reducedMotion) return;
  ctx.save(); ctx.globalAlpha = .30 * strength;
  for (let i = 0; i < 34; i++) {
    const angle = i * 2.39996323, drift = (time * .52 + i * .271) % 1;
    const inner = height * (.45 + drift * .24), outer = Math.max(width, height) * 1.1;
    ctx.strokeStyle = i % 4 ? '#fbe4ba' : '#cba5ff'; ctx.lineWidth = i % 3 ? 1.2 : 3.0;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer); ctx.stroke();
  }
  ctx.restore();
}

function drawImpactBurst(cx, cy, age, anime = false) {
  if (age < 0 || reducedMotion) return;
  const pulse = Math.max(0, 1 - age / .46);
  ctx.save(); ctx.translate(cx, cy); ctx.strokeStyle = anime ? '#fff3ca' : '#ffe2a2'; ctx.globalAlpha = pulse;
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8, inner = height * .035, outer = height * (.12 + (i % 3) * .025 + age * .16);
    ctx.lineWidth = i % 2 ? 2 : 4; ctx.beginPath(); ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer); ctx.stroke();
  }
  ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 0, height * (.07 + age * .38), height * (.12 + age * .4), -.35, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  // One soft impact exposure, never a repeated strobe.
  if (age < .075) { ctx.fillStyle = `rgba(255,232,195,${.17 * (1 - age / .075)})`; ctx.fillRect(0, 0, width, height); }
}

function drawEyeCutin(alpha = 1) {
  if (reducedMotion || alpha <= 0) return;
  const x = width * .17, y = height * .24, w = width * .66, h = height * .23;
  ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = '#090411'; ctx.strokeStyle = '#ffe0a0'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + 24, y); ctx.lineTo(x + w, y + 3); ctx.lineTo(x + w - 24, y + h); ctx.lineTo(x, y + h - 3); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.clip();
  const portrait = lobbyMrM.image;
  const [sx, sy, sw, sh] = (frames.mrM.eyeCrop || [.48, .07, .23, .12]).map((value, index) => value * (index % 2 ? portrait.naturalHeight : portrait.naturalWidth));
  const eyeScale = Math.max(w / sw, h / sh), eyeWidth = sw * eyeScale, eyeHeight = sh * eyeScale;
  ctx.drawImage(portrait, sx, sy, sw, sh, x + (w - eyeWidth) / 2, y + (h - eyeHeight) / 2, eyeWidth, eyeHeight);
  const wash = ctx.createLinearGradient(x, y, x + w, y); wash.addColorStop(0, '#170b29aa'); wash.addColorStop(.5, '#e5b04b00'); wash.addColorStop(1, '#170b2999'); ctx.fillStyle = wash; ctx.fillRect(x, y, w, h); ctx.restore();
}

function drawFinisherCloseup(age, { winner = 'mrM', anime = false, outcome = 'landed', forceClose = false } = {}) {
  const loser = winner === 'mrM' ? 'bigTank' : 'mrM';
  const direction = winner === 'mrM' ? 1 : -1;
  const bodyHeight = Math.min(height * .65, width * .38), floor = height * .91;
  const winnerHome = width * (winner === 'mrM' ? .32 : .68), loserHome = width * (winner === 'mrM' ? .68 : .32);
  const footZoom = smooth(age / .32), pan = forceClose ? 1 : smooth((age - 1.0) / .60);
  const punch = smooth((age - 1.47) / (finisherImpactAt - 1.47));
  const contactAge = age - finisherImpactAt, recoil = outcome === 'landed' ? smooth(Math.max(0, contactAge) / .45) : 0;
  const headX = loserHome - direction * bodyHeight * (outcome === 'blocked' ? .13 : .025);
  const headY = floor - bodyHeight * (outcome === 'blocked' ? .76 : .84);
  const glove = advancedGeometry(winner, 'powerImpact', bodyHeight);
  const point = glove?.frame.contact || (glove ? [winner === 'mrM' ? glove.right : glove.left, glove.top + (glove.bottom - glove.top) * .20] : [0, 0]);
  const gloveDX = glove ? (point[0] - glove.anchorX) * glove.scale : direction * bodyHeight * .37;
  const gloveDY = glove ? (point[1] - glove.anchorY) * glove.scale : -bodyHeight * .84;
  const connectX = headX - gloveDX, connectFloor = headY - gloveDY;
  const rootX = mix(winnerHome, connectX, punch);
  const rootFloor = mix(floor, Math.max(floor - bodyHeight * .08, Math.min(floor + bodyHeight * .08, connectFloor)), punch);
  const focusX = mix(winnerHome, (connectX + loserHome) * .5 + direction * bodyHeight * .05, pan);
  const focusY = mix(floor - bodyHeight * .055, floor - bodyHeight * .76, pan);
  const zoom = mix(mix(1, 1.8, footZoom), 2.55, pan);
  const originX = mix(winnerHome, width * .50, footZoom), originY = mix(focusY, height * .80, footZoom);
  const cameraY = mix(originY, height * .54, pan);
  ctx.save(); ctx.translate(originX, cameraY); ctx.scale(zoom, zoom); ctx.translate(-focusX, -focusY);
  // The ring and its contact shadows share the fighters' camera transform.
  // Leaving the ring fixed made planted boots appear to float above the ropes.
  ctx.fillStyle = '#10091c'; ctx.fillRect(-width, -height, width * 3, height * 3);
  if (arena.image.complete && arena.image.naturalWidth) drawCover(arena.image);
  ctx.fillStyle = anime ? '#160a30ba' : '#0c05196b'; ctx.fillRect(-width, -height, width * 3, height * 3);
  if (anime) {
    const aura = ctx.createRadialGradient(focusX, floor - bodyHeight * .5, 4, focusX, floor - bodyHeight * .5, bodyHeight * .8);
    aura.addColorStop(0, '#c17aff40'); aura.addColorStop(1, '#3b124600'); ctx.fillStyle = aura; ctx.fillRect(-width, -height, width * 3, height * 3);
  }
  const loserX = loserHome + direction * bodyHeight * (outcome === 'whiff' ? punch * .34 : recoil * .13);
  ctx.fillStyle = '#08020b90';
  for (const x of [rootX, loserX]) { ctx.beginPath(); ctx.ellipse(x, floor + 2, bodyHeight * .29, bodyHeight * .035, 0, 0, Math.PI * 2); ctx.fill(); }
  drawFullBody(loser, 'stand', loserX, floor - recoil * bodyHeight * .018, bodyHeight, { tilt: direction * recoil * .07 });
  if (age < 1.13 && !forceClose) {
    const step = Math.min(3, Math.floor(age / .25));
    drawAdvanced(winner, `shuffle${step}`, winnerHome, floor, bodyHeight);
    app.dataset.footworkPose = `${winner}:${step}`;
  } else {
    drawAdvanced(winner, age < 1.64 ? 'powerLoad' : 'powerImpact', rootX, rootFloor, bodyHeight);
  }
  ctx.restore();
  if (pan > .3) drawSpeedLines(width * .52, height * .49, age, anime ? .90 : .35);
  const screenHitX = originX + (rootX + gloveDX - focusX) * zoom;
  const screenHitY = cameraY + (rootFloor + gloveDY - focusY) * zoom;
  if (outcome === 'landed') drawImpactBurst(screenHitX, screenHitY, contactAge, anime);
  if (anime && age >= 1.03 && age < 1.42) drawEyeCutin(Math.min(1, (1.42 - age) / .12));
  if (outcome !== 'landed' && contactAge >= 0) {
    ctx.save(); ctx.fillStyle = outcome === 'blocked' ? '#9cdbff' : '#e1c9ef'; ctx.textAlign = 'center'; ctx.font = `italic 900 ${Math.max(20, height * .055)}px Arial`;
    ctx.fillText(outcome === 'blocked' ? 'GUARDED' : 'MISSED', width * .5, height * .82); ctx.restore();
  }
  ctx.fillStyle = '#09040ff0'; ctx.fillRect(0, 0, width, height * .075); ctx.fillRect(0, height * .94, width, height * .06);
  app.dataset.cinematic = age < 1 ? 'shuffle' : age < 1.47 ? 'camera-pan' : age < finisherImpactAt ? 'slow-motion-punch' : 'impact';
}

function beginCinematicCamera(camera, tint = '#11071c70') {
  ctx.save(); ctx.translate(camera.x, camera.y); ctx.scale(camera.zoom, camera.zoom); ctx.translate(-camera.focusX, -camera.focusY);
  ctx.fillStyle = '#10091c'; ctx.fillRect(-width, -height, width * 3, height * 3);
  if (arena.image.complete && arena.image.naturalWidth) drawCover(arena.image);
  ctx.fillStyle = tint; ctx.fillRect(-width, -height, width * 3, height * 3);
}

function cameraPoint(camera, x, y) {
  return { x: camera.x + (x - camera.focusX) * camera.zoom, y: camera.y + (y - camera.focusY) * camera.zoom };
}

function posePoint(which, pose, bodyHeight, key = 'contact') {
  const g = advancedGeometry(which, pose, bodyHeight);
  if (!g) return { x: 0, y: -bodyHeight * .8 };
  const point = g.frame[key] || [(g.left + g.right) / 2, g.top + (g.bottom - g.top) * .13];
  return { x: (point[0] - g.anchorX) * g.scale, y: (point[1] - g.anchorY) * g.scale };
}

function drawInkSlash(age, color, vertical = false) {
  if (reducedMotion || age < 0 || age > .38) return;
  const fade = 1 - age / .38;
  ctx.save(); ctx.globalAlpha = fade * .72; ctx.translate(width * .5, height * .5); ctx.rotate(vertical ? -.18 : -.82);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * height * .035;
    ctx.fillStyle = i % 2 ? '#08020e' : color;
    ctx.beginPath(); ctx.moveTo(x - 6, -height * .65); ctx.lineTo(x + 6, -height * .4); ctx.lineTo(x + 2, height * .65); ctx.lineTo(x - 2, height * .15); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawSignatureScene(age) {
  const winner = cinematic.target === 'bigTank' ? 'mrM' : 'bigTank';
  const loser = cinematic.target, signature = cinematic.signature || signatures[winner][0];
  if (signature.type === 'cross') { drawFinisherCloseup(age, { winner, anime: true }); return; }
  const direction = winner === 'mrM' ? 1 : -1;
  const bodyHeight = Math.min(height * .65, width * .38), floor = height * .91;
  const winnerHome = width * (winner === 'mrM' ? .32 : .68), loserHome = width * (winner === 'mrM' ? .68 : .32);
  const comboSetup = signature.type === 'combo' && age < 1.10;
  const strikingPose = comboSetup ? signature.setup : signature.impact;
  const contactAt = comboSetup ? .88 : finisherImpactAt;
  const windupAt = comboSetup ? .51 : signature.type === 'ram' ? .85 : 1.38;
  const reach = smooth((age - windupAt) / (contactAt - windupAt));
  const contactAge = age - contactAt;
  const recoil = smooth(Math.max(0, contactAge) / .36);
  const bodyContact = comboSetup || signature.type === 'ram';
  const headX = loserHome - direction * bodyHeight * .025;
  const headY = floor - bodyHeight * (bodyContact ? signature.type === 'ram' ? .66 : .53 : .84);
  const attackerHeight = bodyHeight * (signature.type === 'elbow' ? 1.08 : 1);
  const strikingPoint = posePoint(winner, strikingPose, attackerHeight);
  const connectX = headX - strikingPoint.x;
  const connectFloor = Math.max(floor - bodyHeight * .12, Math.min(floor + bodyHeight * .10, headY - strikingPoint.y));
  const rootX = mix(winnerHome, connectX, reach), rootFloor = mix(floor, connectFloor, reach);
  const pan = comboSetup ? smooth(age / .65) : smooth((age - .22) / 1.18);
  let zoom = mix(1.3, 2.55, pan), focusY = floor - bodyHeight * .79;
  if (signature.type === 'uppercut') focusY = mix(floor - bodyHeight * .27, floor - bodyHeight * .77, pan);
  if (signature.type === 'headbutt') { zoom = mix(1.55, 2.7, smooth(age / 1.1)); focusY = floor - bodyHeight * .80; }
  if (signature.type === 'elbow') { zoom = mix(1.3, 2.35, pan); focusY = floor - bodyHeight * mix(.95, .90, pan); }
  if (signature.type === 'combo') { zoom = mix(1.25, 2.5, smooth(age / .7)); focusY = mix(floor - bodyHeight * .52, floor - bodyHeight * .82, smooth((age - 1.08) / .57)); }
  if (signature.type === 'ram') { zoom = mix(1.05, 2.05, smooth((age - .65) / 1.12)); focusY = mix(floor - bodyHeight * .43, floor - bodyHeight * .78, pan); }
  const camera = { x: width * .5, y: height * .53, zoom,
    focusX: mix(winnerHome, headX - direction * bodyHeight * .12, pan), focusY };
  beginCinematicCamera(camera, signature.type === 'uppercut' ? '#24113b8c' : '#17091e72');
  ctx.fillStyle = '#07010d88';
  for (const x of [rootX, loserHome]) { ctx.beginPath(); ctx.ellipse(x, floor + 2, bodyHeight * .28, bodyHeight * .035, 0, 0, Math.PI * 2); ctx.fill(); }
  const lift = signature.type === 'uppercut' && !comboSetup ? recoil * bodyHeight * .11 : 0;
  const knockback = recoil * bodyHeight * (signature.type === 'ram' ? .18 : .07);
  drawFullBody(loser, 'stand', loserHome + direction * knockback, floor - lift, bodyHeight, { tilt: direction * recoil * (bodyContact ? .10 : .065) });
  let pose = signature.load;
  if (signature.type === 'combo') pose = comboSetup ? age < .64 ? signature.load : signature.setup : age < 1.48 ? 'powerLoad' : signature.impact;
  else if (age >= (signature.type === 'ram' ? 1.05 : signature.type === 'uppercut' ? 1.44 : 1.55)) pose = signature.follow && age > 2.04 ? signature.follow : signature.impact;
  drawAdvanced(winner, pose, rootX, rootFloor, attackerHeight);
  ctx.restore();
  const screenContact = cameraPoint(camera, rootX + strikingPoint.x, rootFloor + strikingPoint.y);
  drawSpeedLines(screenContact.x, screenContact.y, age, signature.type === 'ram' ? 1.2 : .65);
  if (signature.type === 'uppercut' && age > 1.48) drawInkSlash(contactAge, signature.color, true);
  if (signature.type === 'elbow' || signature.type === 'headbutt') drawInkSlash(contactAge, signature.color);
  drawImpactBurst(screenContact.x, screenContact.y, contactAge, true);
  if (winner === 'mrM' && age > .60 && age < .93) drawEyeCutin(Math.min(1, (.93 - age) / .12));
  ctx.fillStyle = '#09040ff0'; ctx.fillRect(0, 0, width, height * .075); ctx.fillRect(0, height * .94, width, height * .06);
  app.dataset.cinematic = age < .8 ? 'signature-windup' : age < finisherImpactAt ? 'signature-charge' : 'signature-impact';
  app.dataset.signaturePose = `${winner}:${pose}`;
}

function drawSweat(faceX, faceY, bodyHeight, time, strength = 1) {
  if (reducedMotion) return;
  ctx.save(); ctx.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const life = (time * 1.65 + i * .173) % 1;
    const side = i % 2 ? 1 : -1;
    const x = faceX + side * bodyHeight * (.045 + life * .10);
    const y = faceY - bodyHeight * .045 + life * life * bodyHeight * .24;
    ctx.globalAlpha = (1 - life) * .80 * strength; ctx.strokeStyle = i % 3 ? '#e2fbff' : '#ae9ce9'; ctx.lineWidth = Math.max(.7, bodyHeight * .006);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + side * bodyHeight * .012, y + bodyHeight * .025); ctx.stroke();
  }
  ctx.restore();
}

function drawRecoveryScene() {
  const target = cinematic.target, other = target === 'mrM' ? 'bigTank' : 'mrM';
  const bodyHeight = Math.min(height * .65, width * .38), floor = height * .91;
  const rootX = width * (target === 'mrM' ? .32 : .68), otherX = width * (target === 'mrM' ? .84 : .24);
  const stage = engine.recoveryStage, stageProgress = Math.max(0, Math.min(1, engine.recoveryStageProgress || 0));
  const elapsed = engine.recoveringElapsed || 0;
  const sitUp = stage === 'sit-up', shaking = stage === 'head-shake', standing = stage === 'stand';
  let pose = shaking && !reducedMotion && Math.floor(elapsed * 8) % 2 ? 'sitRight' : 'sitLeft';
  if (standing) pose = stageProgress < .66 ? 'kneel' : 'recoverStand';
  const face = posePoint(target, pose, bodyHeight, 'face');
  const downFace = { x: rootX + (target === 'mrM' ? -.30 : .30) * bodyHeight, y: floor - bodyHeight * .16 };
  const faceX = rootX + face.x, faceY = floor + face.y;
  const zoomIn = sitUp ? smooth(stageProgress / .8) : 1;
  const zoomOut = standing ? smooth(stageProgress) : 0;
  const cinematicAmount = zoomIn * (1 - zoomOut);
  const camera = { x: mix(rootX, width * .50, cinematicAmount), y: mix(floor - bodyHeight * .5, height * .47, cinematicAmount),
    zoom: mix(1, 2.45, cinematicAmount),
    focusX: mix(rootX, sitUp ? mix(downFace.x, faceX, smooth(stageProgress)) : faceX, cinematicAmount),
    focusY: mix(floor - bodyHeight * .5, sitUp ? mix(downFace.y, faceY, smooth(stageProgress)) : faceY, cinematicAmount) };
  if (reducedMotion) { camera.zoom = 1; camera.focusX = rootX; camera.x = rootX; camera.focusY = floor - bodyHeight * .5; camera.y = camera.focusY; }
  beginCinematicCamera(camera, '#140a2372');
  drawFullBody(other, 'stand', otherX, floor, bodyHeight);
  const seatedAlpha = sitUp ? smooth(stageProgress / .36) : 1;
  if (seatedAlpha < 1) drawFullBody(target, 'down', rootX + (target === 'mrM' ? -1 : 1) * bodyHeight * .10, floor, bodyHeight, { alpha: 1 - seatedAlpha });
  // Seated hips touch the mat behind the boots. Follow that contact point
  // through the same pose scale and camera as the sprite, including its fade.
  const geometry = advancedGeometry(target, pose, bodyHeight), shadow = geometry?.frame.groundShadow;
  const shadowX = shadow ? rootX + (shadow.center[0] - geometry.anchorX) * geometry.scale : rootX;
  const shadowY = shadow ? floor + (shadow.center[1] - geometry.anchorY) * geometry.scale : floor + 2;
  ctx.save(); ctx.globalAlpha = seatedAlpha; ctx.fillStyle = '#08020b80'; ctx.beginPath();
  ctx.ellipse(shadowX, shadowY, shadow ? shadow.radiusX * geometry.scale : bodyHeight * .3,
    shadow ? shadow.radiusY * geometry.scale : bodyHeight * .045, shadow?.angle || 0, 0, Math.PI * 2);
  ctx.fill(); ctx.restore();
  drawAdvanced(target, pose, rootX, floor, bodyHeight, { alpha: seatedAlpha });
  drawSweat(faceX, faceY, bodyHeight, elapsed, standing ? 1 - stageProgress : .8);
  ctx.restore();
  if (!reducedMotion && cinematicAmount > .3) drawSpeedLines(width * .50, height * .46, elapsed, .22 * cinematicAmount);
  ctx.fillStyle = `rgba(9,4,15,${.92 * cinematicAmount})`; ctx.fillRect(0, 0, width, height * .075); ctx.fillRect(0, height * .94, width, height * .06);
  app.dataset.cinematic = 'recovery-closeup'; app.dataset.recoveryStage = stage;
  app.dataset.recoveryPose = `${target}:${pose}`;
}

function drawPowerScene(age) {
  if (reducedMotion) {
    const l = layout(); drawFighter('bigTank', powerScene.outcome === 'blocked' ? 3 : age >= powerImpactAt && powerScene.outcome === 'landed' ? 5 : 0, l.right, l.baseY, l.scale);
    drawFighter('mrM', age < powerImpactAt ? 0 : 2, l.left + 40 * l.scale, l.baseY, l.scale);
    app.dataset.cinematic = 'power'; return;
  }
  const mapped = age < powerImpactAt ? 1.03 + (finisherImpactAt - 1.03) * age / powerImpactAt : finisherImpactAt + (age - powerImpactAt) * .68;
  drawFinisherCloseup(mapped, { winner: 'mrM', anime: true, outcome: powerScene.outcome, forceClose: true });
  app.dataset.cinematic = age < .35 ? 'anime-cutin' : age < powerImpactAt ? 'power-charge' : 'power-impact';
}

function drawKnockdownScene(age) {
  if (!cinematic.terminal && engine.countValue > 0) age = Math.max(age, CONFIG.knockdownCinematicDuration);
  const target = cinematic.target, opponentFalls = target === 'bigTank';
  const bodyHeight = Math.min(height * .65, width * .38), floor = height * .91;
  const retreat = opponentFalls ? 0 : smooth((age - finisherFallAt) / .55);
  const left = width * .32, right = width * mix(.68, .84, retreat);
  const rising = !cinematic.terminal && engine.knockdownStage === 'rising';
  ctx.fillStyle = '#09041235'; ctx.fillRect(0, 0, width, height);
  if (rising) { drawRecoveryScene(); return; }
  if (age < finisherFallAt && !reducedMotion) { drawSignatureScene(age); return; }
  drawFullBody(opponentFalls ? 'mrM' : 'bigTank', 'stand', opponentFalls ? left : right, floor, bodyHeight);
  const center = opponentFalls ? right : left;
  if (reducedMotion) {
    drawFullBody(target, age < CONFIG.knockdownCinematicDuration ? 'stand' : 'down', center, floor, bodyHeight);
    app.dataset.cinematic = age < CONFIG.knockdownCinematicDuration ? 'windup' : 'down';
  } else if (age < CONFIG.knockdownCinematicDuration) {
    const fall = Math.max(0, Math.min(1, (age - finisherFallAt) / (CONFIG.knockdownCinematicDuration - finisherFallAt)));
    const settle = Math.max(0, Math.min(1, (fall - .78) / .22));
    const direction = opponentFalls ? 1 : -1;
    if (settle < 1) drawFullBody(target, 'fall', center + direction * fall * bodyHeight * .10, floor, bodyHeight, { tilt: direction * fall * .42, alpha: 1 - settle });
    if (settle > 0) drawFullBody(target, 'down', center + direction * bodyHeight * .10, floor, bodyHeight, { alpha: settle });
    app.dataset.cinematic = 'fall';
  } else {
    drawFullBody(target, 'down', center + (opponentFalls ? 1 : -1) * bodyHeight * .10, floor, bodyHeight);
    app.dataset.cinematic = 'down';
  }
}

function drawLobbyFighters() {
  const stage = lobbyStage || { x: 0, y: 0, width, height };
  const floor = stage.y + stage.height * .82;
  const bodyHeight = stage.height * .92;
  const tankX = stage.x + stage.width * .82, playerX = stage.x + stage.width * .18;
  for (const [x, color] of [[playerX, '#ffd15c38'], [tankX, '#d155ff38']]) {
    const glow = ctx.createRadialGradient(x, floor - bodyHeight * .50, 0, x, floor - bodyHeight * .50, bodyHeight * .65);
    glow.addColorStop(0, color); glow.addColorStop(1, '#8142b400');
    ctx.fillStyle = glow; ctx.fillRect(stage.x, stage.y, stage.width, stage.height);
  }
  // The lobby uses dedicated high-resolution waist-up DOM portraits.
  // Keep only the atmospheric lighting here; full-body fitting is for the ring.
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#130b20'; ctx.fillRect(0, 0, width, height);
  ctx.save();
  const movement = reducedMotion ? 0 : shake;
  ctx.translate(Math.sin(clock * 94) * movement * 17, Math.cos(clock * 107) * movement * 9);
  if (arena.image.complete && arena.image.naturalWidth) drawCover(arena.image);
  const dark = ctx.createLinearGradient(0, 0, 0, height); dark.addColorStop(0, '#10061c35'); dark.addColorStop(.5, '#10061c05'); dark.addColorStop(1, '#10061c4a');
  ctx.fillStyle = dark; ctx.fillRect(0, 0, width, height);
  const playingCinematic = cinematic && (cinematic.terminal ? clock - cinematic.at < celebrationStart : engine.opponent.phase === 'knockdown');
  if (assetsReady && mode === 'ready') drawLobbyFighters();
  else if (assetsReady && powerScene) drawPowerScene(clock - powerScene.at);
  else if (assetsReady && playingCinematic) drawKnockdownScene(clock - cinematic.at);
  else if (assetsReady) {
    const l = layout(), p = engine.player, o = engine.opponent;
    const idle = mode === 'ready';
    const bob = reducedMotion ? 0 : Math.sin(clock * (idle ? 2 : 6)) * 2.3 * l.scale;
    let playerPose = 0, tankPose = 0;
    let px = l.left, tx = l.right, py = l.baseY + bob, ty = l.baseY - bob;
    let playerTilt = 0, tankTilt = 0;
    let playerScale = l.scale, tankScale = l.scale;
    if (!idle) {
      if (p.blocking) playerPose = 3;
      if (p.dodging) {
        playerPose = 4;
        const slip = Math.sin(Math.PI * Math.min(1, p.dodgeElapsed / CONFIG.dodgeDuration));
        px += (p.dodgeDirection === 'left' ? -38 : 20) * l.scale * slip;
        py += 7 * l.scale * slip;
      }
      if (p.ducking) {
        playerPose = advancedFrames?.mrM.frames.duckBodyLoad ? 'duckBodyLoad' : 'duck';
        px -= 8 * l.scale * Math.sin(Math.PI * Math.min(1, p.duckElapsed / CONFIG.duckDuration));
      }
      if (p.attackRemaining > 0) {
        const progress = Math.min(1, 1 - p.attackRemaining / p.attackDuration);
        const drive = Math.sin(Math.PI * progress);
        if (p.attackType === 'bodyJab') {
          playerPose = progress < .22 || progress > .86 ? 'duckBodyLoad' : p.punchSide === 'left' ? 'duckBodyLeft' : 'duckBodyRight';
        } else if (p.attackType === 'uppercut') {
          playerPose = progress < .30 ? 'uppercutLoad' : progress < .63 ? 'uppercutDrive' : 'uppercutFinish';
          const step = smooth((progress - .18) / .45);
          px += step * 78 * l.scale; playerTilt = -.018 * step;
        } else if (p.attackType === 'headbutt') {
          playerPose = progress < .17 ? 'headbuttWindup' : 'headbutt';
          px += drive * 105 * l.scale; py += drive * 7 * l.scale; playerTilt = .055 * drive;
        } else if (p.attackType === 'power') {
          playerPose = 'powerImpact'; px += 50 * l.scale;
        } else {
          playerPose = p.punchSide === 'left' ? 1 : 2;
          px += drive * 32 * l.scale;
        }
      }
      if (p.hurtRemaining > 0 && !p.blocking) {
        playerPose = 5;
        const recoil = Math.sin(Math.min(1, (clock - playerHurt) / .25) * Math.PI);
        px -= recoil * 16 * l.scale;
        if (enemyMove === 'body') { playerTilt = .09 * recoil; py += 10 * recoil * l.scale; }
      }
      if (o.phase === 'guard') tankPose = 3;
      if (o.phase === 'windup') {
        tankPose = ['elbow', 'body'].includes(o.attackType) ? `${o.attackType}Windup` : 0;
        tx += o.phaseProgress * 9 * l.scale; tankTilt = o.phaseProgress * .015;
        if (o.attackType === 'body') ty += o.phaseProgress * 5 * l.scale;
      }
      if (o.phase === 'attack') {
        const drive = Math.sin(Math.PI * o.phaseProgress);
        tankPose = ['elbow', 'body'].includes(o.attackType) ? o.attackType : o.attackSide === 'left' ? 1 : 2;
        tx -= drive * (o.attackType === 'elbow' ? 68 : o.attackType === 'body' ? 76 : 42) * l.scale;
        if (o.attackType === 'body') { ty += drive * 8 * l.scale; tankTilt = -.04 * drive; }
        if (o.attackType === 'uppercut') ty -= drive * 9 * l.scale;
      }
      const enemyHurtAge = clock - enemyHurt;
      const enemyRecoilDuration = enemyReactionDuration;
      if (enemyHurtAge >= 0 && enemyHurtAge < enemyRecoilDuration) {
        tankPose = 5;
        const recoil = Math.sin(Math.min(1, enemyHurtAge / enemyRecoilDuration) * Math.PI);
        tx += recoil * (enemyHurtMove === 'headbutt' ? 42 : 23) * l.scale * enemyHurtPower;
        tankTilt = .025 * recoil * enemyHurtPower;
        if (enemyHurtMove === 'uppercut') { ty -= recoil * 24 * l.scale; tankTilt = .085 * recoil; }
        if (enemyHurtMove === 'bodyJab') { ty += recoil * 11 * l.scale; tankTilt = -.055 * recoil; }
      }
      if (clock - lastBlockedAt < .13) tankPose = 3;
    }
    if (finalResult && ['finishing', 'finished', 'paused'].includes(mode)) {
      if (clock - finishAt >= celebrationStart && ['win', 'knockout'].includes(finalResult.reason)) {
        const danceTime = Math.min(celebrationEnd - celebrationStart, clock - finishAt - celebrationStart);
        const winner = finalResult.reason === 'win' ? 'mrM' : 'bigTank';
        const enter = reducedMotion ? 1 : Math.min(1, danceTime / .38);
        const eased = enter * enter * (3 - 2 * enter);
        const rhythm = winner === 'mrM' ? .4167 : .3125;
        const poses = winner === 'mrM' ? [0,1,0,2,0,3,2,3] : [0,1,0,2,1,2,0,3];
        const index = reducedMotion ? 3 : poses[Math.floor(danceTime / rhythm) % poses.length];
        const phase = danceTime / rhythm * Math.PI;
        const danceScale = l.scale + (Math.min(height * .89 / 535, width * .48 / 512) - l.scale) * eased;
        const sway = reducedMotion ? 0 : Math.sin(phase) * (winner === 'mrM' ? 22 : 14) * danceScale;
        const bounce = reducedMotion ? 0 : Math.abs(Math.sin(phase)) * (winner === 'mrM' ? 8 : 16) * danceScale;
        const lean = reducedMotion ? 0 : Math.sin(phase) * (winner === 'mrM' ? .025 : .045);
        const origin = winner === 'mrM' ? l.left : l.right;
        const danceX = origin + (width * .5 - 256 * danceScale - origin) * eased + sway;
        const danceY = l.baseY + (height * 1.10 - l.baseY) * eased - bounce;
        if (winner === 'mrM') { playerPose = `victory${index}`; px = danceX; py = danceY; playerScale = danceScale; playerTilt = lean; }
        else { tankPose = `victory${index}`; tx = danceX; ty = danceY; tankScale = danceScale; tankTilt = lean; }
        app.dataset.victoryPose = `${winner}-${index}`;
        if (!reducedMotion) {
          ctx.save();
          const light = ctx.createRadialGradient(width * .5, height * .50, 10, width * .5, height * .50, height * .55);
          light.addColorStop(0, winner === 'mrM' ? '#dfb85a38' : '#ba76e536'); light.addColorStop(1, '#b65bec00');
          ctx.fillStyle = light; ctx.fillRect(0, 0, width, height);
          for (let i = 0; i < 30; i++) {
            const x = (width * (i * .61803399 % 1) + Math.sin(danceTime * 1.8 + i) * 14) % width;
            const y = (danceTime * (58 + i % 7 * 9) + i * 53) % (height + 40) - 20;
            ctx.globalAlpha = .55; ctx.fillStyle = i % 3 === 0 ? '#bb7bed' : '#f5cd79';
            ctx.save(); ctx.translate(x, y); ctx.rotate(danceTime * 2 + i); ctx.fillRect(-2, -4, 4, 8); ctx.restore();
          }
          ctx.restore();
        }
      }
    }
    ctx.fillStyle = '#06030b75';
    const standingShadows = [];
    if (finalResult?.reason !== 'knockout') standingShadows.push(px + 230 * playerScale);
    if (finalResult?.reason !== 'win') standingShadows.push(tx + 300 * tankScale);
    for (const x of standingShadows) { ctx.beginPath(); ctx.ellipse(x, height * .96, 160 * l.scale, 19 * l.scale, 0, 0, Math.PI * 2); ctx.fill(); }
    if (p.dodging && !idle && !reducedMotion && !finalResult) {
      drawFighter('mrM', 4, px + 25 * l.scale, py, l.scale, { alpha: .12 });
      drawFighter('mrM', 4, px + 12 * l.scale, py, l.scale, { alpha: .18 });
    }
    const crouch = typeof playerPose === 'string' && playerPose.startsWith('duckBody') ? crouchPlacement(l) : null;
    const drawPlayer = () => finalResult?.reason === 'knockout'
      ? drawFullBody('mrM', 'down', width * .24, height * .91, Math.min(height * .55, width * .32))
      : crouch
        ? drawAdvanced('mrM', playerPose, crouch.x, crouch.y, crouch.height)
        : advancedFrames?.mrM.frames[playerPose]
        ? drawAdvanced('mrM', playerPose, px + 235 * l.scale, py + 212 * l.scale, 720 * playerScale, { tilt: playerTilt })
        : drawFighter('mrM', playerPose, px, py, playerScale, { tilt: playerTilt, glow: p.blocking && !idle ? '#52aaf555' : '' });
    const drawTank = () => finalResult?.reason === 'win'
      ? drawFullBody('bigTank', 'down', width * .77, height * .91, Math.min(height * .55, width * .32))
      : drawFighter('bigTank', tankPose, tx, ty, tankScale, { tilt: tankTilt, glow: !idle && o.phase === 'windup' && o.phaseProgress > .62 ? '#ff6d624a' : '' });
    if (app.dataset.winner !== 'bigTank' && (playerPose === 1 || playerPose === 2 || typeof playerPose === 'string')) { drawTank(); drawPlayer(); } else { drawPlayer(); drawTank(); }
  }
  for (const ring of rings) {
    const t = 1 - ring.life / ring.max;
    ctx.globalAlpha = (1 - t) * .75; ctx.strokeStyle = ring.color; ctx.lineWidth = 2.5 * (1 - t) + .6;
    const r = (12 + t * (ring.blocked ? 30 : 45)) * height / 700;
    ctx.beginPath(); ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const a = i * Math.PI * 2 / 7, r2 = r + 7;
      ctx.beginPath(); ctx.moveTo(ring.x + Math.cos(a) * r, ring.y + Math.sin(a) * r);
      ctx.lineTo(ring.x + Math.cos(a) * r2, ring.y + Math.sin(a) * r2); ctx.stroke();
    }
  }
  for (const particle of particles) {
    ctx.globalAlpha = Math.min(1, particle.life / .16); ctx.fillStyle = particle.color;
    ctx.beginPath(); ctx.ellipse(particle.x, particle.y, particle.size, particle.size * .55, -.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const floater of floaters) {
    ctx.globalAlpha = Math.min(1, floater.life * 3); ctx.fillStyle = floater.color;
    ctx.font = `900 italic ${Math.max(14, height * .032)}px Arial`; ctx.textAlign = 'center'; ctx.shadowColor = '#150623'; ctx.shadowBlur = 12;
    ctx.fillText(floater.text, floater.x, floater.y); ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = 1;
  if (hurtTint > 0 && !reducedMotion) {
    const tint = ctx.createRadialGradient(width / 2, height / 2, height * .15, width / 2, height / 2, width * .6);
    tint.addColorStop(0, '#ff345d00'); tint.addColorStop(1, `rgba(225,30,70,${hurtTint * 1.6})`); ctx.fillStyle = tint; ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

function frame(t) {
  const dt = Math.min(Math.max((t - lastFrame) / 1000, 0), .05); lastFrame = t;
  updateBoot(dt);
  const frozen = mode === 'paused' || document.hidden || (portrait && mode !== 'ready');
  if (!frozen) clock += dt;
  if (mode === 'countdown' && !frozen) {
    countdown -= dt;
    $('countdown').textContent = countdown > 1.3 ? '3' : countdown > .65 ? '2' : '1';
    if (countdown <= 0) { engine.resume(); consumeEvents(); setMode('running'); audio.play('bell'); toast('FIGHT!', '', .55, 3); }
  }
  if (mode === 'running' && !frozen) {
    if (powerScene) {
      const age = clock - powerScene.at;
      if (!powerScene.impactPlayed && age >= powerImpactAt) {
        powerScene.impactPlayed = true;
        if (powerScene.hit) {
          enemyHurt = clock; enemyHurtMove = 'power'; enemyHurtPower = 2; enemyReactionDuration = .30;
          audio.play('power'); audio.voice?.('tank', 'hurt');
          if (!reducedMotion) shake = .20;
        } else audio.play(powerScene.outcome === 'blocked' ? 'block' : 'duck');
      }
      if (age >= powerSceneDuration) { powerScene = null; delete app.dataset.cinematic; }
    } else if (hitStop > 0 && !engine.knockdownTarget) hitStop = Math.max(0, hitStop - dt);
    else {
      if (sample) demonstration();
      consumeEvents();
      if (!powerScene) engine.step(dt);
      consumeEvents();
    }
    if (engine.elapsed >= nextTaunt && engine.opponent.phase === 'guard') {
      audio.voice?.(engine.points >= 10 ? 'mrM' : 'tank', 'taunt');
      nextTaunt = engine.elapsed + 14;
    }
    refreshHUD();
  }
  if (!frozen) {
    if (cinematic) {
      const age = clock - cinematic.at;
      const signature = cinematic.signature;
      if (!cinematic.terminal && !cinematic.chargePlayed && age >= .65) { cinematic.chargePlayed = true; audio.play('powerCharge'); }
      if (signature?.type === 'combo' && !cinematic.terminal && !cinematic.setupImpactPlayed && age >= .88) {
        cinematic.setupImpactPlayed = true; audio.play('body'); if (!reducedMotion) shake = .10;
      }
      if (!cinematic.impactPlayed && age >= finisherImpactAt) {
        cinematic.impactPlayed = true; audio.play(signature?.sound || (cinematic.isPower ? 'power' : 'ko'));
        audio.voice?.(cinematic.target === 'mrM' ? 'mrM' : 'tank', 'hurt');
        if (!reducedMotion) shake = .16;
      }
      if (engine.knockdownStage === 'rising' && !cinematic.recoveryVoicePlayed && (engine.recoveringElapsed || 0) >= .8) {
        cinematic.recoveryVoicePlayed = true; audio.play('rise', { character: cinematic.target === 'mrM' ? 'mrM' : 'tank' });
      }
      if (cinematic.terminal && !cinematic.voicePlayed && age >= 3.15) {
        cinematic.voicePlayed = true;
        audio.voice(cinematic.target === 'bigTank' ? 'mrM' : 'tank', 'win');
      }
    }
    if (mode === 'running' && engine.countValue > 0) {
      const count = engine.countValue;
      if (count !== lastDownCount) { lastDownCount = count; audio.play('count'); $('announcer').textContent = `Referee count: ${count}.`; }
    }
    const dueImpacts = pendingImpacts.filter(effect => effect.at <= clock);
    pendingImpacts = pendingImpacts.filter(effect => effect.at > clock);
    for (const effect of dueImpacts) { if (effect.guardBreak) guardBreakImpact(); else landedImpact(effect.event); }
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 280 * dt; p.life -= dt; }
    particles = particles.filter(p => p.life > 0).slice(-180);
    for (const r of rings) r.life -= dt;
    rings = rings.filter(r => r.life > 0);
    for (const f of floaters) { f.y -= 35 * dt; f.life -= dt; }
    floaters = floaters.filter(f => f.life > 0);
    shake = Math.max(0, shake - dt); hurtTint = Math.max(0, hurtTint - dt);
  }
  if (clock > toastUntil) { $('toast').classList.remove('show'); toastPriority = 0; }
  if (mode === 'finishing' && finalResult) {
    const hasWinner = ['win', 'knockout'].includes(finalResult.reason);
    const dancing = hasWinner && clock - finishAt >= celebrationStart;
    $('celebration').hidden = !dancing;
    $('hud').hidden = hasWinner;
    $('knockdown-banner').hidden = !hasWinner || dancing;
    if (hasWinner && !dancing) {
      const age = clock - finishAt;
      $('knockdown-title').textContent = finalResult.reason === 'win' ? 'KNOCKOUT KANG.' : 'MR. M IS DOWN.';
      $('knockdown-copy').textContent = finalResult.reason === 'win' ? 'ALL 20 POINTS. HE’S NOT GETTING UP.' : `${finalResult.points} / 20 POINTS · FIGHT OVER`;
    }
    if (clock - finishAt > (hasWinner ? celebrationEnd : .35)) showResult();
  }
  draw(); requestAnimationFrame(frame);
}

function bindPress(id, action) {
  const button = $(id);
  button.addEventListener('pointerdown', event => {
    event.preventDefault();
    if (button.disabled) return;
    button.setPointerCapture(event.pointerId); button.classList.add('pressed'); action();
  });
  const clear = () => button.classList.remove('pressed');
  button.addEventListener('pointerup', clear); button.addEventListener('pointercancel', clear); button.addEventListener('lostpointercapture', clear);
  button.addEventListener('click', event => { if (event.detail === 0 && !button.disabled) action(); });
}
bindPress('left-punch', () => punch('left'));
bindPress('right-punch', () => punch('right'));
bindPress('uppercut', () => special('uppercut'));
bindPress('headbutt', () => special('headbutt'));
bindPress('power', () => special('power'));
bindPress('dodge', () => dodge());
bindPress('duck', duck);
$('block').addEventListener('pointerdown', event => { event.preventDefault(); if ($('block').disabled) return; $('block').setPointerCapture(event.pointerId); block(true); });
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) $('block').addEventListener(event, () => block(false));
$('block').addEventListener('keydown', event => { if (['Space', 'Enter'].includes(event.code)) { event.preventDefault(); block(true); } });
$('block').addEventListener('keyup', event => { if (['Space', 'Enter'].includes(event.code)) { event.preventDefault(); block(false); } });
app.addEventListener('pointerdown', event => {
  if (event.target.closest('button') || mode !== 'running' || sample) return;
  pointerStarts.set(event.pointerId, { x: event.clientX, y: event.clientY });
});
app.addEventListener('pointerup', event => {
  const start = pointerStarts.get(event.pointerId); pointerStarts.delete(event.pointerId);
  if (!start || mode !== 'running' || sample) return;
  const dx = event.clientX - start.x, dy = event.clientY - start.y;
  if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(dy)) dodge(dx < 0 ? 'left' : 'right');
});
app.addEventListener('pointercancel', event => pointerStarts.delete(event.pointerId));

$('exit-demo').addEventListener('click', exitDemo);
$('start').addEventListener('click', () => startFight());
$('watch').addEventListener('click', () => startFight(true));
$('replay').addEventListener('click', () => startFight());
$('menu').addEventListener('click', returnToMenu);
$('pause').addEventListener('click', () => pauseFight());
$('resume').addEventListener('click', resumeFight);
$('quit').addEventListener('click', () => {
  if (sample) exitDemo();
  else if (finalResult) showResult();
  else { engine.finish('skip'); consumeEvents(); refreshHUD(); }
});
$('show-result').addEventListener('click', showResult);
$('how').addEventListener('click', () => { $('help-layer').hidden = false; $('help-close').focus({ preventScroll: true }); });
$('help-close').addEventListener('click', () => { $('help-layer').hidden = true; $('how').focus({ preventScroll: true }); });
$('fullscreen').addEventListener('click', () => { if (maximized || nativeFullscreenElement()) void restoreDisplay(); else void enterLandscape(); });
$('rotate-button').addEventListener('click', () => { void enterLandscape(); });
$('display-close').addEventListener('click', closeDisplayHelp);
function refreshAudioButton() {
  const label = audio.enabled ? 'Mute audio' : 'Enable audio';
  $('sound').setAttribute('aria-pressed', String(audio.enabled)); $('sound').setAttribute('aria-label', label); $('sound').title = label;
  $('sound').querySelector('use').setAttribute('href', audio.enabled ? '#i-speaker' : '#i-muted');
}
$('sound').addEventListener('click', () => { audio.setEnabled(!audio.enabled); refreshAudioButton(); });
addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === 'Escape' && !$('display-help').hidden) { event.preventDefault(); closeDisplayHelp(); return; }
  if (!$('display-help').hidden) return;
  if (event.code === 'Escape' && maximized && !nativeFullscreenElement()) { event.preventDefault(); void restoreDisplay(); return; }
  if (event.code === 'Escape' && !$('help-layer').hidden) { $('help-layer').hidden = true; $('how').focus(); return; }
  if ((event.code === 'KeyP' || event.code === 'Escape') && !event.repeat) {
    event.preventDefault(); if (mode === 'paused') resumeFight(); else pauseFight(); return;
  }
  if (mode !== 'running' || portrait || sample) return;
  if (event.code === 'Space') { event.preventDefault(); block(true); return; }
  if (event.repeat) return;
  if (event.code === 'KeyJ') { event.preventDefault(); punch('left'); }
  if (event.code === 'KeyK') { event.preventDefault(); punch('right'); }
  if (event.code === 'KeyU') { event.preventDefault(); special('uppercut'); }
  if (event.code === 'KeyH') { event.preventDefault(); special('headbutt'); }
  if (event.code === 'KeyF') { event.preventDefault(); special('power'); }
  if (event.code === 'KeyS' || event.code === 'ArrowDown') { event.preventDefault(); duck(); }
  if (event.code === 'KeyA' || event.code === 'ArrowLeft') { event.preventDefault(); dodge('left'); }
  if (event.code === 'KeyD' || event.code === 'ArrowRight') { event.preventDefault(); dodge('right'); }
});
addEventListener('keyup', event => { if (event.code === 'Space') { event.preventDefault(); block(false); } });
addEventListener('blur', () => { releaseInputs(); pauseFight('The fight paused while you were away.'); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { releaseInputs(); pauseFight('The fight paused while you were away.'); audio.pause(); }
  lastFrame = performance.now();
});
window.KnockoutKang = Object.freeze({
  start: options => startFight(Boolean(options?.sample)),
  punch, uppercut: () => special('uppercut'), headbutt: () => special('headbutt'), powerPunch: () => special('power'), dodge, duck, block, rise,
  pause: pauseFight, resume: resumeFight,
  exitDemo,
  finish: () => {
    if (finalResult && ['finishing', 'paused'].includes(mode)) showResult();
    else if (['running', 'countdown', 'paused'].includes(mode)) { engine.finish('skip'); consumeEvents(); refreshHUD(); }
  },
  getState: () => ({ ...engine.snapshot(), sample, demo: true, presentation: mode, powerCinematic: Boolean(powerScene), landscapeRequired: true }),
  onFinish: callback => { onFinish = typeof callback === 'function' ? callback : null; }
});

$('best').textContent = `BEST ${best} / 20`;
refreshAudioButton(); setMode('ready'); syncViewport(); refreshHUD();
requestAnimationFrame(frame);

// Play4Perks: no full screen button where the browser or the page does not allow it.
if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) $('fullscreen').style.display = 'none';
