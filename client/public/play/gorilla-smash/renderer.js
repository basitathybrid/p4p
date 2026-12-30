/* Gorilla Smash — the royal palace, furry fighters and impact animation. */
import { FIGHTER_SCALE, ARENA_BOUNDS, POWER_SHOWS } from './engine.js?v=10';

const W = 1200, H = 700;
const GOLD = '#ffcf65';
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const mix = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;
const SETTINGS = {
  hero: { cell: 0, width: 194, height: 204, facing: 1 },
  punch: { cell: 1, width: 227, height: 207, facing: 1 },
  hyena: { cell: 2, width: 133, height: 145, facing: 1, color: '#be7f42' },
  wolf: { cell: 3, width: 143, height: 158, facing: -1, color: '#a9bac3' },
  cat: { cell: 4, width: 126, height: 139, facing: -1, color: '#555366' },
  boar: { cell: 5, width: 160, height: 147, facing: -1, color: '#9c5d43' },
  boss: { cell: 5, width: 236, height: 225, facing: -1, color: '#c07647' },
  scarab: { width: 140, height: 68, facing: 1, color: '#6a8e67' },
  golem: { width: 315, height: 250, facing: 1, color: '#e6a348', name: 'OBSIDIAN GOLEM' },
  behemoth: { width: 330, height: 255, facing: -1, color: '#a5e3f3', name: 'FROSTFANG' },
};
const POWER_ART = {
  rage: { name: 'ROYAL RAGE', color: '#ffb465', subtitle: 'THE KING AWAKENS', effect: 'TRIPLE DAMAGE' },
  thunder: { name: 'THUNDERSTORM', color: '#87e9ff', subtitle: 'SPLIT THE HEAVENS', effect: 'CHAIN LIGHTNING', cell: 0 },
  frost: { name: 'FROST NOVA', color: '#c0f3ff', subtitle: 'A KINGDOM OF ICE', effect: 'FREEZE + SHATTER', cell: 1 },
  meteor: { name: 'METEOR FISTS', color: '#ffb475', subtitle: 'BRING DOWN THE SKY', effect: 'EXPLOSIVE STRIKES', cell: 2 },
  titan: { name: 'TITAN GUARD', color: '#ffe8a2', subtitle: 'THE CROWN WILL NOT FALL', effect: 'ROYAL ARMOR', cell: 3 },
};
const SLAM_CELLS = { lift: 0, groundLeft: 1, groundRight: 2, chestLeft: 3, chestRight: 4, recovery: 5 };
const ENEMY_POSE_ROW = { hyena: 0, wolf: 1, cat: 2, boar: 3, boss: 3 };
// Expression art is sampled only around the jaw. Every body, limb, crown and
// foot remains the original pixel and uses exactly the original atlas bounds.
const MOUTH_PATCHES = {
  fighters: { width: 1536, height: 1024, patches: [
    [274, 62, 106, 112, 'gorilla'], [775, 60, 106, 114, 'gorilla'],
    [1328, 143, 130, 120, 'hyena'], [109, 580, 204, 132, 'wolf'],
    [623, 622, 81, 86, 'cat'], [1092, 605, 132, 132, 'boar'],
  ], fallback: [[315, 100, 56, 65, 'gorilla'], [810, 102, 59, 61, 'gorilla'], [1366, 190, 75, 65, 'hyena'], [133, 631, 69, 75, 'wolf'], [649, 658, 54, 54, 'cat'], [1132, 675, 56, 55, 'boar']] },
  enemyAttacks: { width: 1024, height: 1536, patches: [
    [247, 80, 85, 100, 'hyena'], [682, 72, 85, 87, 'hyena'],
    [243, 435, 87, 100, 'wolf'], [696, 428, 100, 105, 'wolf'],
    [259, 823, 77, 88, 'cat'], [692, 802, 84, 85, 'cat'],
    [261, 1217, 103, 108, 'boar'], [708, 1214, 88, 101, 'boar'],
  ], fallback: [[269, 115, 54, 54, 'hyena'], [700, 105, 58, 53, 'hyena'], [270, 470, 55, 62, 'wolf'], [730, 475, 59, 56, 'wolf'], [279, 862, 50, 44, 'cat'], [716, 849, 50, 44, 'cat'], [290, 1276, 50, 46, 'boar'], [725, 1265, 56, 48, 'boar']] },
  spinKick: { width: 1254, height: 1254, patches: [
    [324, 119, 108, 101, 'gorilla'], [968, 125, 85, 82, 'gorilla'],
    [251, 773, 85, 78, 'gorilla'], [956, 748, 99, 99, 'gorilla'],
  ], fallback: [[373, 158, 46, 51, 'gorilla'], [1006, 167, 44, 41, 'gorilla'], [288, 804, 43, 46, 'gorilla'], [1003, 791, 46, 48, 'gorilla']] },
  scarab: { width: 1983, height: 793, patches: [[1420, 505, 382, 245, 'scarab']] },
};

function path(ctx, pts, fill, stroke, line = 1) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
function oval(ctx, x, y, rx, ry, color, rotate = 0) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rotate, 0, TAU); ctx.fill();
}
function roundBox(ctx, x, y, w, h, r, fill, stroke, line = 1) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else {
    // Older embedded mobile browsers still get the complete game.
    const radius = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    ctx.moveTo(x + radius, y); ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius); ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius); ctx.quadraticCurveTo(x, y, x + radius, y); ctx.closePath();
  }
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
function star(ctx, x, y, radius, points = 8, color = GOLD, spin = 0) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const a = i * Math.PI / points + spin;
    const r = i % 2 ? radius * 0.43 : radius;
    pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
  }
  path(ctx, pts, color);
}
function crown(ctx, x, y, size, glow = false) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size / 100, size / 100);
  if (glow) { ctx.shadowColor = '#ffd567'; ctx.shadowBlur = 15; }
  const g = ctx.createLinearGradient(0, -45, 0, 0);
  g.addColorStop(0, '#fff5a0'); g.addColorStop(.48, '#ffcf47'); g.addColorStop(1, '#aa5e11');
  path(ctx, [[-47, -32], [-25, -15], [-20, -43], [0, -24], [21, -48], [26, -15], [47, -35], [39, 0], [-39, 0]], g, '#fff0a3', 2.2);
  roundBox(ctx, -40, -2, 80, 10, 3, '#d49228', '#ffe78a', 2);
  [-26, 0, 26].forEach((xx, i) => oval(ctx, xx, 2, i === 1 ? 5 : 3.8, 4.4, '#bd2631'));
  ctx.restore();
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.ctx) throw new Error('This browser could not start the 2D game canvas. Please open the game in Safari, Chrome or Firefox.');
    this.clock = 0;
    this.effects = [];
    this.texts = [];
    this.rings = [];
    this.streaks = [];
    this.powerEffects = [];
    this.images = {};
    this.expressionAtlases = {};
    this.atlas = [];
    this.attackAtlas = [];
    this.spinAtlas = [];
    this.slamAtlas = [];
    this.giantAtlas = [];
    this.giantMotionAtlas = [];
    this.optionalAssetsReady = Promise.resolve({});
    this.scarabRect = null;
    this.cameraX = W / 2;
    this.viewport = { width: W, height: H, scale: 1, offsetX: 0, offsetY: 0 };
    this.reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.background = this.createPalace();
    this.resize();
  }

  async loadAssets(onProgress = null) {
    let completed = 0;
    const total = 13;
    const load = (src, core = true) => new Promise((resolve) => {
      const img = new Image();
      let complete = false;
      const finish = (value) => {
        if (complete) return;
        complete = true; clearTimeout(timer); resolve(value);
        if (core) { completed++; onProgress?.({ completed, total }); }
      };
      const timer = setTimeout(() => finish(null), 12000);
      img.onload = () => finish(img);
      img.onerror = () => finish(null);
      img.src = src;
    });
    // Display each asset as soon as it arrives. The optional large portrait
    // must never delay the core arena or the fighter silhouettes.
    const coreAssets = Promise.all([
      load(new URL('./assets/palace.png', import.meta.url).href).then(img => {
        if (img) this.images.palace = img;
        return img;
      }),
      load(new URL('./assets/fighters.png', import.meta.url).href).then(img => {
        if (img) { this.images.fighters = img; this.atlas = this.measureAtlas(img); }
        return img;
      }),
      load(new URL('./assets/rage-portrait.png?v=9', import.meta.url).href).then(img => {
        if (img) this.images.ragePortrait = img;
        return img;
      }),
      load(new URL('./assets/scarab.png?v=9', import.meta.url).href).then(img => {
        if (img) { this.images.scarab = img; this.scarabRect = this.measureCells(img, 1, 1)[0]; }
        return img;
      }),
      load(new URL('./assets/enemy-attacks.png?v=9', import.meta.url).href).then(img => {
        if (img) { this.images.enemyAttacks = img; this.attackAtlas = this.measureCells(img, 2, 4); }
        return img;
      }),
      load(new URL('./assets/gorilla-spin-kick.png?v=9', import.meta.url).href).then(img => {
        if (img) { this.images.spinKick = img; this.spinAtlas = this.measureCells(img, 2, 2); }
        return img;
      }),
      load(new URL('./assets/fighters-closed.png?v=9', import.meta.url).href).then(img => { if (img) this.images.fightersClosed = img; return img; }),
      load(new URL('./assets/enemy-attacks-closed.png?v=9', import.meta.url).href).then(img => { if (img) this.images.enemyAttacksClosed = img; return img; }),
      load(new URL('./assets/gorilla-spin-kick-closed.png?v=9', import.meta.url).href).then(img => { if (img) this.images.spinKickClosed = img; return img; }),
      load(new URL('./assets/scarab-closed.png?v=9', import.meta.url).href).then(img => { if (img) this.images.scarabClosed = img; return img; }),
      load(new URL('./assets/gorilla-slam.png?v=9', import.meta.url).href).then(img => {
        if (img) { this.images.slam = img; this.slamAtlas = this.measureCells(img, 3, 2); }
        return img;
      }),
      load(new URL('./assets/giant-monsters.png?v=9', import.meta.url).href).then(img => {
        if (img) { this.images.giants = img; this.giantAtlas = this.measureCells(img, 2, 2); }
        return img;
      }),
      load(new URL('./assets/power-cinematics.png?v=9', import.meta.url).href).then(img => { if (img) this.images.powerCinematics = img; return img; }),
    ]);
    // Alternate shows and giant motion are optional presentation layers. They
    // begin after core downloads so they cannot compete with the first fight,
    // and neither this promise nor any failed image blocks the Play button.
    this.optionalAssetsReady = coreAssets.then(async () => {
      const entries = await Promise.all([
        load(new URL('./assets/giant-motion.png?v=9', import.meta.url).href, false).then(img => {
          if (img) { this.images.giantMotion = img; this.giantMotionAtlas = this.measureCells(img, 3, 2); }
          return ['giantMotion', !!img];
        }),
        ...['rage', 'thunder', 'frost', 'meteor', 'titan'].map(id =>
          load(new URL(`./assets/power-${id}-shows.png?v=9`, import.meta.url).href, false).then(img => {
            if (img) this.images['show_' + id] = img;
            return ['show_' + id, !!img];
          })
        ),
      ]);
      return Object.fromEntries(entries);
    });
    const [palace, fighters, ragePortrait, scarab, enemyAttacks, spinKick, fightersClosed, enemyAttacksClosed, spinKickClosed, scarabClosed, slam, giants, powerCinematics] = await coreAssets;
    return { palace: !!palace, fighters: !!fighters, ragePortrait: !!ragePortrait, scarab: !!scarab, enemyAttacks: !!enemyAttacks, spinKick: !!spinKick, fightersClosed: !!fightersClosed, enemyAttacksClosed: !!enemyAttacksClosed, spinKickClosed: !!spinKickClosed, scarabClosed: !!scarabClosed, slam: !!slam, giants: !!giants, powerCinematics: !!powerCinematics };
  }

  mouthOpen(f, state = this.lastState || {}) {
    if (!f || ['menu', 'won', 'lost'].includes(state.mode) || f.hp <= 0 || f.phase === 'dead' || (f.hurtTimer || 0) > 0 || (f.dodgeTimer || 0) > 0 || (f.freezeTime || 0) > 0) return false;
    const hero = f.isHero || f.type === 'hero' || f === state.player;
    if (hero) {
      if (f.slamActive) return ['groundLeft', 'groundRight', 'chestLeft', 'chestRight'].includes(f.slamPhase);
      if (f.punchPhase === 'impact') return true;
      if (f.spinKickActive) {
        const time = Number.isFinite(f.spinKickTime) ? f.spinKickTime : (f.spinKickProgress || 0) * (f.spinKickDuration || .52);
        return time >= .12 && time <= .4;
      }
      return !f.pendingSlam && !f.slamPhase && (f.slamTimer || 0) > .22;
    }
    if ((f.type === 'golem' || f.type === 'behemoth') && f.phase === 'taunt') return f.giantEmote?.vocal === true;
    return f.phase === 'attack' || (f.phase === 'airborne' && !f.landingResolved && ['drop', 'leap'].includes(f.airKind));
  }

  expressionImage(kind, open) {
    const original = this.images[kind];
    if (!original || open) return original;
    const variant = this.images[kind + 'Closed'];
    const cached = this.expressionAtlases[kind];
    if (cached?.original === original && cached.variant === variant) return cached.image;
    const config = MOUTH_PATCHES[kind];
    if (!config) return original;
    const image = document.createElement('canvas');
    image.width = original.naturalWidth || original.width;
    image.height = original.naturalHeight || original.height;
    const c = image.getContext('2d');
    if (!c) return null;
    c.drawImage(original, 0, 0);
    const ux = image.width / config.width, uy = image.height / config.height;
    for (const [px, py, pw, ph, type] of (variant ? config.patches : config.fallback || config.patches)) {
      const x = px * ux, y = py * uy, w = pw * ux, h = ph * uy;
      if (variant) {
        const sx = (variant.naturalWidth || variant.width) / config.width;
        const sy = (variant.naturalHeight || variant.height) / config.height;
        c.save();
        c.beginPath(); c.rect(x, y, w, h); c.clip();
        c.clearRect(x, y, w, h);
        c.drawImage(variant, px * sx, py * sy, pw * sx, ph * sy, x, y, w, h);
        c.restore();
      } else this.drawClosedJaw(c, x, y, w, h, type);
    }
    this.expressionAtlases[kind] = { original, variant, image };
    return image;
  }

  drawClosedJaw(c, x, y, w, h, type) {
    // A sealed procedural muzzle keeps the rule intact while optional face
    // art is loading or unavailable. No teeth or open mouth remain visible.
    c.save(); c.translate(x, y);
    const palette = { gorilla: ['#332d30', '#625653'], hyena: ['#855031', '#c59a6b'], wolf: ['#67717a', '#c3c7c6'], cat: ['#26242a', '#4b464e'], boar: ['#75452f', '#ad7350'], scarab: ['#18251f', '#967a2e'] }[type];
    const fill = c.createLinearGradient(0, 0, w, h);
    fill.addColorStop(0, palette[1]); fill.addColorStop(1, palette[0]);
    roundBox(c, 0, 0, w, h, Math.min(w, h) * .17, fill);
    c.strokeStyle = type === 'scarab' ? '#dfb957' : '#201c20'; c.lineWidth = Math.max(1, w * .045); c.lineCap = 'round';
    c.beginPath(); c.moveTo(w * .12, h * .47); c.quadraticCurveTo(w * .5, h * .60, w * .88, h * .43); c.stroke();
    c.restore();
  }

  measureCells(img, columns, rows) {
    const scratch = document.createElement('canvas');
    scratch.width = img.naturalWidth; scratch.height = img.naturalHeight;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    if (ctx) ctx.drawImage(img, 0, 0);
    const rects = [];
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      const x0 = Math.floor(col * img.naturalWidth / columns), y0 = Math.floor(row * img.naturalHeight / rows);
      const width = Math.floor((col + 1) * img.naturalWidth / columns) - x0;
      const height = Math.floor((row + 1) * img.naturalHeight / rows) - y0;
      let minX = width, minY = height, maxX = -1, maxY = -1;
      try {
        const data = ctx.getImageData(x0, y0, width, height).data;
        for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
          if (data[(y * width + x) * 4 + 3] > 35) {
            minX = Math.min(minX, x); minY = Math.min(minY, y);
            maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
          }
        }
      } catch { /* Transparent full-cell fallback remains valid without pixel readback. */ }
      if (maxX < 0) { minX = minY = 0; maxX = width - 1; maxY = height - 1; }
      const left = Math.max(0, minX - 2), top = Math.max(0, minY - 2);
      rects.push({ x: x0 + left, y: y0 + top, w: Math.min(width, maxX + 3) - left, h: Math.min(height, maxY + 3) - top });
    }
    return rects;
  }

  measureAtlas(img) {
    const unitX = img.naturalWidth / 1536, unitY = img.naturalHeight / 1024;
    // The extended punch crosses the nominal second grid boundary.
    const cells = [[0, 0, 512, 512], [512, 0, 580, 512], [1092, 0, 444, 512], [0, 512, 512, 512], [512, 512, 512, 512], [1024, 512, 512, 512]];
    const scratch = document.createElement('canvas');
    scratch.width = img.naturalWidth; scratch.height = img.naturalHeight;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const rects = [];
    for (let cell = 0; cell < 6; cell++) {
      const [cx, cy, cellWidth, cellHeight] = cells[cell];
      const x0 = Math.floor(cx * unitX), y0 = Math.floor(cy * unitY);
      const width = Math.floor(cellWidth * unitX), height = Math.floor(cellHeight * unitY);
      let minX = width, minY = height, maxX = 0, maxY = 0, found = false;
      try {
        const d = ctx.getImageData(x0, y0, width, height).data;
        for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
          if (d[(y * width + x) * 4 + 3] > 35) {
            found = true; minX = Math.min(minX, x); minY = Math.min(minY, y);
            maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
          }
        }
      } catch { /* A safe full-cell fallback preserves the visible asset. */ }
      if (!found) { minX = 0; minY = 0; maxX = width - 1; maxY = height - 1; }
      const pad = 2;
      rects.push({ x: x0 + Math.max(0, minX - pad), y: y0 + Math.max(0, minY - pad), w: Math.min(width - minX, maxX - minX + pad * 2 + 1), h: Math.min(height - minY, maxY - minY + pad * 2 + 1) });
    }
    return rects;
  }

  resize() {
    // The CSS landscape fallback rotates the root, not the logical canvas.
    const width = Math.max(1, this.canvas.clientWidth || W), height = Math.max(1, this.canvas.clientHeight || H);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.canvas.width = Math.round(width * dpr); this.canvas.height = Math.round(height * dpr);
    }
    this.dpr = dpr;
    this.viewport.width = width; this.viewport.height = height;
    this.viewport.backgroundScale = Math.max(width / W, height / H);
    // Fit every ground lane; only the decorative palace uses cover sizing.
    this.viewport.scale = Math.min(width / W, height / H);
    this.viewport.offsetY = (height - H * this.viewport.scale) / 2;
    this.updateCamera(this.lastState, 1);
  }

  updateCamera(state, dt) {
    const v = this.viewport;
    const visible = v.width / v.scale;
    const desired = visible >= W ? W / 2 : clamp(state?.player?.x ?? W / 2, visible / 2, W - visible / 2);
    this.cameraX = mix(this.cameraX, desired, Math.min(1, dt * 5.5));
    this.cameraX = clamp(this.cameraX, Math.min(W / 2, visible / 2), Math.max(W / 2, W - visible / 2));
    v.offsetX = v.width / 2 - this.cameraX * v.scale;
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const v = this.viewport;
    const rotated = this.canvas.closest?.('#game')?.dataset.rotated === 'true';
    const x = rotated
      ? (clientY - rect.top) * v.width / Math.max(1, rect.height)
      : (clientX - rect.left) * v.width / Math.max(1, rect.width);
    const y = rotated
      ? (rect.right - clientX) * v.height / Math.max(1, rect.width)
      : (clientY - rect.top) * v.height / Math.max(1, rect.height);
    return { x: (x - v.offsetX) / v.scale, y: (y - v.offsetY) / v.scale };
  }

  effect(event) {
    if (!event || !event.type) return;
    const x = event.x ?? 600, y = event.y ?? ARENA_BOUNDS.bottom;
    const height = Math.max(0, event.z || 0);
    const addParticles = (count, colors, spread = 130, up = 65) => {
      for (let i = 0; i < count; i++) {
        const life = rand(.22, .6);
        this.effects.push({ x, y: y - up * FIGHTER_SCALE - height, vx: rand(-spread, spread) * 1.25, vy: rand(-spread * 1.3, spread * .4), gravity: 450, size: rand(2, 6) * 1.4, color: colors[i % colors.length], life, maxLife: life, spin: rand(0, TAU), star: i % 4 === 0 });
      }
    };
    const text = (label, color = '#fff5c5', size = 29, life = .8, offset = 90) => this.texts.push({ x: x + rand(-14, 14), y: y - offset * FIGHTER_SCALE - height, label, color, size: size * 1.15, life, maxLife: life, tilt: rand(-.08, .08) });
    if (event.type === 'hit') {
      addParticles(event.critical ? 19 : 10, ['#ffe59b', '#ffb938', '#fff5d1'], 190, 75);
      if (event.critical) text('CRITICAL!', '#fff191', 23, .7, 132);
      else if (Math.random() < .24) text(['POW!', 'BONK!', 'WHAM!'][Math.floor(Math.random() * 3)], '#ffdf74', 30, .55, 130);
      if (event.damage) text(String(Math.round(event.damage)), '#fff7d7', event.critical ? 29 : 22, .6, 89);
    } else if (event.type === 'enemyDeath') {
      addParticles(event.boss ? 45 : 15, ['#ffd371', '#fff4bc', '#ce9b3f'], event.boss ? 320 : 210, 70);
      if (event.boss) { text('KING OF THE PALACE!', '#ffe494', 38, 1.6, 180); this.rings.push({ x, y, radius: 25, target: 380, life: .9, maxLife: .9, color: '#ffd66d' }); }
      else if (Math.random() < .4) text(['SEE YA!', 'FLUFF OFF!', 'SIT DOWN!', 'BOOP!'][Math.floor(Math.random() * 4)], '#ffe294', 22, .85, 130);
    } else if (event.type === 'punchImpact') {
      this.streaks.push({ x, y: y - 123 * FIGHTER_SCALE - height, facing: event.facing || 1, heavy: event.heavy, life: .16, maxLife: .16 });
    } else if (event.type === 'slam') {
      addParticles(28, ['#ffce5f', '#fff3af', '#ff963a'], 280, 8);
      this.rings.push({ x, y: y - 5, radius: 15, target: event.radius || 210 * FIGHTER_SCALE, life: .65, maxLife: .65, color: '#ffd675' });
      this.rings.push({ x, y: y - 5, radius: 10, target: (event.radius || 210 * FIGHTER_SCALE) * .8, life: .4, maxLife: .4, color: '#fff2c3' });
      if ((event.beat ?? event.index ?? 0) < 2) text('ROYAL SLAM!', '#ffe586', 36, .8, 190);
    } else if (event.type === 'chestBeat') {
      const side = event.side === 'left' || event.side === -1 ? -1 : 1;
      this.rings.push({ x: x + side * 34, y: y - 240, radius: 8, target: 62, life: .24, maxLife: .24, color: '#ffe6b9', upright: true });
      for (let i = 0; i < 6; i++) this.effects.push({ x: x + side * 34, y: y - 240, vx: rand(-80, 80), vy: rand(-90, 40), gravity: 80, size: 3, color: '#ffdf99', life: .2, maxLife: .2, spin: 0, star: true });
    } else if (event.type === 'rage') {
      addParticles(65, ['#ff773c', '#ffd46b', '#fff3aa', '#fffbe1'], 460, 55);
      const radius = event.radius || 400;
      for (const [target, life, color] of [[radius * 1.15, 1, '#ff7846'], [radius, .8, '#ffe199'], [radius * .8, .55, '#fff7d6']]) {
        this.rings.push({ x, y, radius: 14, target, life, maxLife: life, color });
      }
      text('KING UNLEASHED!', '#ffdb77', 40, 1.1, 245);
    } else if (event.type === 'powerActivated' && event.power !== 'rage') {
      const art = POWER_ART[event.power] || POWER_ART.rage;
      addParticles(38, [art.color, '#ffffff', art.color + 'aa'], 340, 55);
      this.rings.push({ x, y, radius: 18, target: event.radius || 400, life: .85, maxLife: .85, color: art.color });
      text((event.showName || art.name).toUpperCase() + '!', art.color, 29, .9, 230);
    } else if (event.type === 'powerPulse') {
      const art = POWER_ART[event.power] || POWER_ART.rage;
      const hero = this.lastState?.player;
      const targetX = event.targetX ?? x, targetY = event.targetY ?? y;
      const life = event.power === 'meteor' ? .42 : event.power === 'thunder' ? .24 : .55;
      this.powerEffects.push({ power: event.power, kind: event.kind, x: event.fromX ?? (event.power === 'thunder' ? x : hero?.x ?? x), y: event.fromY ?? (event.power === 'thunder' ? y - 180 : (hero?.y ?? y) - 230), targetX, targetY, radius: event.radius || 170, life, maxLife: life });
      if (event.power === 'frost' || event.power === 'titan') this.rings.push({ x, y, radius: 12, target: event.radius || 270, life: .6, maxLife: .6, color: art.color });
      addParticles(event.power === 'meteor' ? 13 : 6, [art.color, '#ffffff'], 180, 65);
    } else if (event.type === 'spinKickImpact') {
      addParticles(15, ['#fff8ce', '#ffd66f', '#ff9c4b'], 210, 65);
      text('SPIN KICK!', '#ffe9a4', 27, .6, 155);
    } else if (event.type === 'jump') {
      addParticles(9, ['#c8ac80', '#f6d49a'], 105, 1);
    } else if (event.type === 'land') {
      addParticles(20, ['#e0be89', '#b99b70'], 175, 0);
      this.rings.push({ x, y, radius: 30, target: 77 * FIGHTER_SCALE, life: .28, maxLife: .28, color: '#d4bc8b80' });
    } else if (event.type === 'footstep') {
      if (!this.reduceMotion) for (let i = 0; i < 5; i++) {
        this.effects.push({ x: x + (event.side || event.stepSide || 1) * 40 * FIGHTER_SCALE + rand(-10, 10), y: y - 3, vx: rand(-40, 40), vy: rand(-27, -7), gravity: 85, size: rand(4, 8), color: '#c8af8250', life: .26, maxLife: .26, spin: 0, star: false });
      }
    } else if (event.type === 'giantStep') {
      if (!this.reduceMotion) for (let i = 0; i < 6; i++) this.effects.push({ x: x + (event.side || 1) * 78 + rand(-9, 9), y: y - 2, vx: rand(-65, 65), vy: rand(-42, -12), gravity: 140, size: rand(4, 8), color: event.enemyType === 'golem' ? '#c6a77a77' : '#c4edf277', life: .30, maxLife: .30, spin: 0, star: false });
      this.rings.push({ x: x + (event.side || 1) * 78, y, radius: 12, target: 60, life: .24, maxLife: .24, color: event.enemyType === 'golem' ? '#d5b88766' : '#bfecf266' });
    } else if (event.type === 'giantTaunt') {
      const labels = { beckon: 'COME CLOSER!', stomp: 'MY PALACE!', sniff: 'I SMELL TROUBLE', snarl: 'TRY ME!' };
      if (labels[event.kind]) text(labels[event.kind], event.enemyType === 'golem' ? '#ffce8d' : '#c9f6ff', 19, .8, 175);
    } else if (event.type === 'giantRoar') {
      const color = event.enemyType === 'golem' ? '#ffce8d' : '#c9f6ff';
      this.rings.push({ x, y: y - 335, radius: 18, target: 145, life: .48, maxLife: .48, color, upright: true });
      text(event.enemyType === 'golem' ? 'ROOOAR!' : 'RAAAAH!', color, 23, .65, 178);
    } else if (event.type === 'playerHit') {
      addParticles(8, ['#ff856e', '#ffb25d'], 130, 90);
    } else if (event.type === 'pickup') {
      addParticles(13, ['#a9f6a5', '#fff59b', '#dbffb5'], 120, 30);
      const healed = Math.max(0, Math.round(event.heal ?? 0));
      if (healed > 0) text(`+${healed} HP`, '#a8f3b1', 24, 1, 125);
    } else if (event.type === 'dodge') {
      for (let i = 0; i < 8; i++) this.effects.push({ x: x + rand(-25, 25), y: y - 10, vx: rand(-50, 50), vy: rand(-35, 15), gravity: 0, size: rand(5, 12), color: '#ded3ba', life: .3, maxLife: .3, spin: 0, star: false });
    } else if (event.type === 'enemyLeap') {
      addParticles(10, ['#d7b889', '#ae8663'], 150, 0);
    } else if (event.type === 'enemyLand') {
      const interrupted = !!event.interrupted;
      addParticles(interrupted ? 8 : 22, interrupted ? ['#c3a981', '#95816b'] : ['#ffc087', '#e68d54', '#d6b179'], interrupted ? 130 : 240, 0);
      this.rings.push({ x, y, radius: 20, target: event.radius || 160, life: interrupted ? .25 : .5, maxLife: interrupted ? .25 : .5, color: interrupted ? '#d8bd9777' : '#ff9063' });
      if (!interrupted && event.boss) text('CRASH!', '#ffc89b', 31, .6, 115);
    } else if (event.type === 'enemyAttack' || event.type === 'giantImpact') {
      const kick = event.attackKind === 'kick', bite = event.attackKind === 'bite';
      if (event.attackKind === 'quake') {
        addParticles(28, ['#f1ad61', '#b78052', '#f4d8a3'], 310, 1);
        this.rings.push({ x, y, radius: 24, target: event.radius || 260, life: .55, maxLife: .55, color: '#eea969' });
        text('EARTHBREAKER', '#ffd09b', 24, .6, 170);
      } else if (event.attackKind === 'charge') {
        addParticles(18, ['#9edfed', '#e9faff', '#6e9db0'], 220, 25);
        this.streaks.push({ x, y: y - 190, facing: event.facing || 1, heavy: true, enemy: true, life: .22, maxLife: .22 });
      } else if (bite) addParticles(6, ['#d9c779', '#9ec9a4'], 100, 22);
      else {
        const facing = event.facing || event.attackFacing || Math.sign((event.targetX ?? x + 1) - x) || 1;
        this.streaks.push({ x: x + facing * 55, y: y - (kick ? 63 : 108) * FIGHTER_SCALE - height, facing, heavy: kick || event.boss, enemy: true, life: .14, maxLife: .14 });
        if (event.boss) addParticles(18, ['#b98c65', '#e1b67e', '#ffa868'], 210, 5);
      }
    } else if (event.type === 'victory') {
      for (let i = 0; i < 100; i++) {
        const life = rand(1.8, 3.3);
        this.effects.push({ x: rand(100, 1100), y: rand(-150, 150), vx: rand(-100, 100), vy: rand(40, 160), gravity: 25, size: rand(3, 7), color: ['#ffe399', '#cf284d', '#ffb440', '#fff9d8'][i % 4], life, maxLife: life, spin: rand(0, TAU), star: i % 8 === 0 });
      }
    } else if (event.type === 'waveStart' && (event.waveIndex ?? event.index) === 0) {
      this.effects.length = 0; this.texts.length = 0; this.rings.length = 0; this.streaks.length = 0; this.powerEffects.length = 0;
    }
    if (this.effects.length > 180) this.effects.splice(0, this.effects.length - 180);
    if (this.texts.length > 16) this.texts.splice(0, this.texts.length - 16);
    if (this.rings.length > 24) this.rings.splice(0, this.rings.length - 24);
    if (this.streaks.length > 24) this.streaks.splice(0, this.streaks.length - 24);
    if (this.powerEffects.length > 18) this.powerEffects.splice(0, this.powerEffects.length - 18);
  }

  render(state = {}, dt = .016) {
    dt = clamp(dt, 0, .05);
    // Pausing must also stop particles, aura, camera and the cinematic frame.
    const paused = state.mode === 'paused';
    const cinematic = (state.cinematicTime || 0) > 0;
    const worldDt = paused || cinematic ? 0 : dt;
    this.clock += worldDt;
    this.lastState = state;
    const c = this.ctx, v = this.viewport;
    this.updateCamera(state, worldDt);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // The cinematic is opaque. Do not redraw the arena under it, and do not
    // advance arena particles while the engine has frozen the simulation.
    if (cinematic) { this.drawPowerCinematic(c, state); return; }
    c.fillStyle = '#100c0d'; c.fillRect(0, 0, v.width, v.height);
    const shake = !this.reduceMotion && state.mode === 'playing' && !cinematic ? Math.min(9, Number(state.screenShake) || 0) : 0;
    const shakeX = Math.sin(this.clock * 137) * shake, shakeY = Math.cos(this.clock * 173) * shake * .65;
    c.save();
    const bgScale = v.backgroundScale || v.scale;
    c.translate(v.width / 2 - this.cameraX * bgScale + shakeX, (v.height - H * bgScale) / 2 + shakeY);
    c.scale(bgScale, bgScale);
    this.drawPalace(c);
    this.drawAmbient(c);
    c.restore();
    c.save();
    c.translate(v.offsetX + shakeX, v.offsetY + shakeY);
    c.scale(v.scale, v.scale);
    const hero = state.player || { x: 600, y: (ARENA_BOUNDS.top + ARENA_BOUNDS.bottom) / 2, facing: 1, hp: 100, maxHp: 100, attackTimer: 0 };
    for (const e of state.enemies || []) {
      if (e.hp <= 0) continue;
      if (['windup', 'telegraph', 'dropWarning', 'airborne'].includes(e.phase)) this.drawTelegraph(c, e);
    }
    for (const ring of this.rings) this.drawRing(c, ring);
    for (const p of state.pickups || []) this.drawPickup(c, p);
    const fighters = (state.enemies || []).map(e => ({ ...e, isHero: false }));
    fighters.push({ ...hero, isHero: true, type: 'hero' });
    fighters.sort((a, b) => (Math.max(0, a.z || 0) > 90 ? 1 : 0) - (Math.max(0, b.z || 0) > 90 ? 1 : 0) || a.y - b.y);
    for (const f of fighters) this.drawShadow(c, f);
    for (const f of fighters) this.drawFighter(c, f, state);
    this.drawPowerEffects(c, worldDt);
    this.drawStreaks(c, worldDt);
    this.drawParticles(c, worldDt);
    this.drawTexts(c, worldDt);
    this.rings = this.rings.filter(r => (r.life -= worldDt) > 0);
    if (v.scale === (v.backgroundScale || v.scale)) this.drawForeground(c);
    c.restore();
    this.drawOffscreenIndicators(c, state);
  }

  drawPalace(c) {
    if (this.images.palace) {
      const img = this.images.palace;
      const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
      const w = img.naturalWidth * s, h = img.naturalHeight * s;
      c.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      const shade = c.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0, 'rgba(10,7,13,.24)'); shade.addColorStop(.35, 'rgba(10,7,13,.07)'); shade.addColorStop(1, 'rgba(10,7,13,.18)');
      c.fillStyle = shade; c.fillRect(0, 0, W, H);
    } else c.drawImage(this.background, 0, 0);
  }

  drawAmbient(c) {
    const t = this.clock;
    c.save(); c.globalCompositeOperation = 'screen';
    for (const x of [95, 1105]) {
      const glow = c.createRadialGradient(x, 204, 2, x, 204, 122 + Math.sin(t * 3 + x) * 5);
      glow.addColorStop(0, '#f9a43e28'); glow.addColorStop(.4, '#f99f2a12'); glow.addColorStop(1, '#f28e2800');
      c.fillStyle = glow; c.fillRect(x - 135, 65, 270, 270);
    }
    for (let i = 0; i < 26; i++) {
      const x = ((i * 131.4 + Math.sin(t * .5 + i) * 15) % 1200);
      const y = 700 - ((t * (12 + i % 8) + i * 71) % 700);
      const alpha = .08 + .24 * (.5 + Math.sin(t * 2 + i) * .5);
      c.globalAlpha = alpha;
      oval(c, x, y, i % 4 === 0 ? 2.2 : 1.2, i % 4 === 0 ? 2.2 : 1.2, '#ffdc88');
    }
    c.restore();
  }

  drawShadow(c, f) {
    if (f.phase === 'dropWarning') return;
    const conf = SETTINGS[f.type] || SETTINGS.hyena;
    const lift = Math.max(0, f.z || 0);
    const shadowScale = clamp(1 - lift / 300, .65, 1);
    const alpha = (f.hp <= 0 ? clamp((f.deadTimer || 0) / .65, 0, 1) : 1) * clamp(1 - lift / 240, .3, 1);
    c.save(); c.translate(f.x, f.y + 3); c.scale(FIGHTER_SCALE, FIGHTER_SCALE);
    c.globalAlpha = alpha * .32;
    oval(c, 0, 1, conf.width * .40 * shadowScale, conf.width * .070 * shadowScale, '#080609');
    if (f.isHero) {
      // The dark contact patches stay under the feet while the body rises.
      c.globalAlpha = alpha * (f.footPlantTimer > 0 ? .64 : .50);
      oval(c, -57, 0, 27 * shadowScale, 7 * shadowScale, '#080609');
      oval(c, 58, 0, 25 * shadowScale, 6.5 * shadowScale, '#080609');
    }
    c.restore();
  }

  spriteMetrics(conf, hero, punching = false) {
    const rect = this.atlas[conf.cell];
    const fit = hero ? SETTINGS.hero.height / rect.h : Math.min(conf.width / rect.w, conf.height / rect.h);
    return { rect, width: rect.w * fit, height: rect.h * fit, fit, anchor: hero ? (punching ? .45 : .55) : .5 };
  }

  drawSpriteLegs(c, metrics, f, stride, bodySettle = 0, image = this.images.fighters) {
    const { rect, width, height, anchor } = metrics;
    const phase = f.stridePhase ?? f.walkTime ?? 0;
    const left = -width * anchor;
    // A few contiguous strips bend the lower legs, without floating the hips
    // or scaling the entire gorilla. The torso overlaps the seam at the knees.
    const top = .68;
    for (let side = 0; side < 2; side++) {
      const cycle = phase + side * Math.PI;
      const travel = Math.cos(cycle) * stride * 8;
      const lift = Math.max(0, Math.sin(cycle)) * stride * 4.5;
      for (let band = 0; band < 4; band++) {
        const t0 = band / 4, t1 = (band + 1) / 4;
        const y0 = top + (1 - top) * t0;
        const y1 = top + (1 - top) * t1;
        const bend0 = t0 * t0, bend1 = t1 * t1;
        const sx = rect.x + side * rect.w / 2;
        const sy = rect.y + rect.h * y0;
        const sw = rect.w / 2, sh = rect.h * (y1 - y0);
        const dx = left + side * width / 2 + travel * (bend0 + bend1) / 2;
        const dy = -height + height * y0 - lift * bend0 + bodySettle * (1 - t0);
        const dh = height * (y1 - y0) - lift * (bend1 - bend0) - bodySettle * (t1 - t0);
        c.drawImage(image, sx, sy, sw, sh, dx, dy, width / 2, dh + .35);
      }
    }
  }

  drawSpriteBody(c, metrics, bodyLean, bodyX, bodyY, image = this.images.fighters) {
    const { rect, width, height, anchor } = metrics;
    const hip = -height * .30;
    c.save(); c.translate(bodyX, hip + bodyY); c.rotate(bodyLean); c.translate(0, -hip);
    c.drawImage(image, rect.x, rect.y, rect.w, rect.h * .755, -width * anchor, -height, width, height * .755);
    c.restore();
  }

  enemyStrikePose(f) {
    if (!['punch', 'kick'].includes(f.attackKind) || f.phase === 'dead') return null;
    const progress = 1 - clamp((f.phaseTimer || 0) / Math.max(.001, f.phaseDuration || 1), 0, 1);
    return f.phase === 'attack' || (f.phase === 'recovery' && progress < .28 && f.attackTimer > 0) ? f.attackKind : null;
  }

  spinKickPose(f) {
    const progress = clamp(f.spinKickProgress ?? (f.spinKickTime || 0) / Math.max(.001, f.spinKickDuration || .52), 0, 1);
    // A full, coherent body replaces the standing sprite at each turn. The
    // rotation is a martial-arts hip turn, never a flat upside-down sprite.
    const cell = progress < .18 ? 0 : progress < .32 ? 1 : progress < .78 ? 2 : 3;
    return { progress, cell };
  }

  drawSpinKick(c, f, raging, open = this.mouthOpen(f)) {
    const { progress, cell } = this.spinKickPose(f);
    const sweeping = progress > .18 && progress < .84;
    if (sweeping) {
      c.save();
      const turn = clamp((progress - .18) / .66, 0, 1);
      c.lineCap = 'round';
      c.strokeStyle = raging ? '#ffd271cc' : '#fff1c799';
      c.lineWidth = raging ? 5 : 3;
      c.beginPath();
      const angle = this.reduceMotion ? -.25 : turn * TAU - Math.PI;
      c.ellipse(4, -89, 128, 31, -.12, angle - 1.7, angle + .15);
      c.stroke();
      if (!this.reduceMotion) {
        c.strokeStyle = '#ffb95566'; c.lineWidth = 2;
        c.beginPath(); c.ellipse(2, -89, 145, 36, -.12, angle - 1.45, angle - .05); c.stroke();
      }
      c.restore();
    }
    const image = this.expressionImage('spinKick', open), rect = this.spinAtlas[cell];
    if (!image || !rect) {
      this.drawGorilla(c, { ...f, attackTimer: 0, mouthOpen: open }, raging);
      return;
    }
    // One common image-to-world scale preserves anatomy across all four
    // poses. Hip anchors align the turn while bent knees change the outline.
    const cellW = this.images.spinKick.naturalWidth / 2, cellH = this.images.spinKick.naturalHeight / 2;
    const hip = [[.535, .565], [.55, .565], [.425, .555], [.535, .60]][cell];
    const sourceHipX = (cell % 2 + hip[0]) * cellW;
    const sourceHipY = (Math.floor(cell / 2) + hip[1]) * cellH;
    const fit = 275 / cellW;
    const dx = (rect.x - sourceHipX) * fit, dy = -74 + (rect.y - sourceHipY) * fit;
    c.save();
    if (raging || f.hurtTimer > .1) {
      c.shadowColor = f.hurtTimer > .1 ? '#ff786c' : '#ffd679'; c.shadowBlur = raging ? 18 : 10;
    }
    c.drawImage(image, rect.x, rect.y, rect.w, rect.h, dx, dy, rect.w * fit, rect.h * fit);
    c.restore();
  }

  drawEnemyStrike(c, f, conf, kind, open = this.mouthOpen(f)) {
    const row = ENEMY_POSE_ROW[f.type];
    const rect = this.attackAtlas[row * 2 + (kind === 'kick' ? 1 : 0)];
    const image = this.expressionImage('enemyAttacks', open);
    if (!rect || !image) return false;
    const scale = conf.height / rect.h;
    const width = rect.w * scale, height = rect.h * scale;
    // The planted ankle stays near the simulation origin. The extended fist
    // or kicking foot has room in front of the body, toward its locked target.
    const anchor = kind === 'kick' ? .27 : .42;
    const progress = 1 - clamp((f.phaseTimer || 0) / Math.max(.001, f.phaseDuration || 1), 0, 1);
    const recoil = f.phase === 'attack' ? Math.sin(progress * Math.PI) * 2 : 1;
    const drive = clamp(f.strikeLunge || 0, 0, 1), secondPunch = kind === 'punch' && f.comboIndex === 1;
    c.save(); c.translate(recoil + drive * 3, 0);
    // Drive from the planted ankle: the second punch rotates the shoulders
    // through a compact cross, and the finishing kick counter-leans the hips.
    c.rotate((kind === 'kick' ? -.016 : secondPunch ? .024 : .011) * drive);
    if (f.hurtTimer > .1) { c.shadowColor = '#fff2b7'; c.shadowBlur = 10; }
    c.drawImage(image, rect.x, rect.y, rect.w, rect.h, -width * anchor, -height, width, height);
    c.restore();
    return true;
  }

  slamPose(f) {
    const phase = Object.hasOwn(SLAM_CELLS, f.slamPhase) ? f.slamPhase : 'lift';
    return { phase, cell: SLAM_CELLS[phase], progress: clamp(f.slamProgress ?? (f.slamTime || 0) / Math.max(.001, f.slamDuration || 1.16), 0, 1) };
  }

  drawSlam(c, f, raging, open = this.mouthOpen(f)) {
    const { phase, cell } = this.slamPose(f);
    const image = this.images.slam;
    // Damage or a terminal screen can interrupt a pose. Never leave the
    // attack sheet's open jaw visible after the mouth predicate closes it.
    const drawCell = !open && ['groundLeft', 'groundRight', 'chestLeft', 'chestRight'].includes(phase) ? 5 : cell;
    const rect = this.slamAtlas[drawCell];
    if (!image || !rect) {
      this.drawGorilla(c, { ...f, attackTimer: 0, mouthOpen: open, slamPhase: phase }, raging);
      return;
    }
    const cellW = image.naturalWidth / 3;
    const reference = this.slamAtlas[5] || rect;
    const fit = SETTINGS.hero.height / Math.max(1, reference.h);
    const centerX = (drawCell % 3 + .5) * cellW;
    // Every pose shares a scale. Its actual soles anchor at y=0, so a bent
    // body lowers naturally instead of stretching back to standing height.
    const dx = (rect.x - centerX) * fit;
    const dy = -rect.h * fit;
    c.save();
    if (raging) { c.shadowColor = '#ffd679'; c.shadowBlur = 15; }
    c.drawImage(image, rect.x, rect.y, rect.w, rect.h, dx, dy, rect.w * fit, rect.h * fit);
    c.restore();
    if (phase === 'groundLeft' || phase === 'groundRight') {
      const side = phase === 'groundLeft' ? -1 : 1;
      c.save(); c.strokeStyle = '#ffe2a9bb'; c.lineWidth = 2.6;
      c.beginPath(); c.ellipse(side * 56, -4, 37, 8, 0, .12, Math.PI - .12); c.stroke();
      c.restore();
    }
  }

  drawGiant(c, f, conf, open) {
    const row = f.type === 'behemoth' ? 1 : 0;
    const attacking = f.phase === 'attack' && open;
    const emote = f.phase === 'taunt' ? f.giantEmote : null;
    const awake = f.hp > 0 && !(f.hurtTimer > 0) && !(f.freezeTime > 0);
    const moving = awake && !emote && !['attack', 'windup', 'dead'].includes(f.phase) && (f.moving || Math.hypot(f.vx || 0, f.vy || 0) > 8);
    const step = Number.isFinite(f.walkTime) ? f.walkTime : 0;
    const gesture = awake && emote ? clamp(emote.progress || 0, 0, 1) : 0;
    const vocal = awake && !!emote && open;
    const motionPose = moving || (awake && emote && ['stomp', 'beckon', 'sniff', 'snarl', 'roar', 'howl'].includes(emote.kind));
    const motionCell = row * 3 + (vocal ? 2 : Math.sin(moving ? step : gesture * TAU) >= 0 ? 0 : 1);
    const useMotion = motionPose && this.images.giantMotion && this.giantMotionAtlas[motionCell];
    const cell = useMotion ? motionCell : row * 2 + (attacking || vocal ? 1 : 0);
    const rect = useMotion ? this.giantMotionAtlas[cell] : this.giantAtlas[cell];
    const image = useMotion ? this.images.giantMotion : this.images.giants;
    const progress = 1 - clamp((f.phaseTimer || 0) / Math.max(.001, f.phaseDuration || 1), 0, 1);
    const load = f.phase === 'windup' ? Math.sin(progress * Math.PI * .5) : 0;
    const drive = attacking ? Math.sin(progress * Math.PI) : 0;
    c.save();
    if (image && rect) {
      const reference = useMotion ? this.giantMotionAtlas[row * 3] : this.giantAtlas[row * 2];
      const otherStep = useMotion ? this.giantMotionAtlas[row * 3 + 1] : reference;
      const refHeight = Math.max(reference?.h || rect.h, otherStep?.h || rect.h);
      const refWidth = Math.max(reference?.w || rect.w, otherStep?.w || rect.w);
      const fit = Math.min(conf.height / Math.max(1, refHeight), conf.width / Math.max(1, refWidth));
      const cols = useMotion ? 3 : 2, cellW = image.naturalWidth / cols;
      const centerX = (cell % cols + .5) * cellW;
      const left = (rect.x - centerX) * fit, height = rect.h * fit, width = rect.w * fit;
      let lean = f.type === 'golem' ? -.018 * load + .022 * drive : -.035 * load + .045 * drive;
      if (moving) lean += Math.sin(step) * (row ? .012 : .008);
      if (awake && emote) {
        const sway = Math.sin(gesture * TAU);
        lean += emote.kind === 'sniff' ? .032 * Math.sin(gesture * Math.PI) : emote.kind === 'beckon' ? -.018 * sway : vocal ? -.012 * Math.sin(gesture * Math.PI) : .012 * sway;
      }
      if (f.hurtTimer > .10) { c.shadowColor = '#fff3ca'; c.shadowBlur = 10; }
      if ((moving || emote) && awake) {
        // Only shoulders and torso transfer weight. The soles stay on the
        // floor, and alternating full-body walk art supplies actual leg poses.
        const cut = .77, overlap = .028;
        c.drawImage(image, rect.x, rect.y + rect.h * cut, rect.w, rect.h * (1 - cut), left, -height * (1 - cut), width, height * (1 - cut));
        const hip = -height * (1 - cut);
        c.save(); c.translate(0, hip); c.rotate(lean); c.translate(0, -hip);
        c.drawImage(image, rect.x, rect.y, rect.w, rect.h * (cut + overlap), left, -height, width, height * (cut + overlap));
        c.restore();
      } else {
        c.rotate(lean);
        c.drawImage(image, rect.x, rect.y, rect.w, rect.h, left, -height, width, height);
      }
      if (vocal) {
        const vocalStart = emote.roarStart ?? .24, vocalEnd = emote.roarEnd ?? .76;
        const intensity = Math.sin(clamp((gesture - vocalStart) / Math.max(.01, vocalEnd - vocalStart), 0, 1) * Math.PI);
        c.strokeStyle = row ? '#c7f7ff99' : '#ffd09799'; c.lineWidth = 1.6;
        for (let i = 0; i < 3; i++) {
          const r = 24 + i * 14 + intensity * 8;
          const angle = conf.facing > 0 ? 0 : Math.PI;
          c.beginPath(); c.arc(conf.facing * 25, -height * .68, r, angle - .55, angle + .55); c.stroke();
        }
      }
    } else {
      c.scale(conf.facing, 1);
      this.drawGiantFallback(c, f, open, drive, load);
    }
    c.restore();
  }

  drawGiantFallback(c, f, open, drive = 0, load = 0) {
    const stone = f.type === 'golem', fur = stone ? '#3e3b3e' : '#a5bccb', edge = stone ? '#bda17a' : '#e8f7ff';
    if (!stone) c.scale(.88, .88);
    const dark = stone ? '#27262b' : '#3e576b', accent = stone ? '#ffb654' : '#a4f1ff';
    const emote = f.phase === 'taunt' ? f.giantEmote : null;
    const active = f.hp > 0 && !(f.freezeTime > 0) && !(f.hurtTimer > 0);
    const walking = active && !emote && (f.moving || Math.hypot(f.vx || 0, f.vy || 0) > 8);
    const stride = walking ? (f.walkTime || 0) : 0;
    const gesture = active && emote ? clamp(emote.progress || 0, 0, 1) : 0;
    for (const side of [-1, 1]) {
      const footLift = walking ? Math.max(0, Math.sin(stride + (side > 0 ? Math.PI : 0))) * 4 : 0;
      const footX = side * 50 + (walking ? Math.cos(stride + (side > 0 ? Math.PI : 0)) * 6 : 0);
      roundBox(c, footX - 27, -69 - footLift * .4, 57, 65 - footLift * .6, 18, dark, edge, 2);
      oval(c, footX, -8 - footLift, 45, 17, fur);
      if (!stone) for (let j = 0; j < 4; j++) path(c, [[footX - 24 + j * 14, -10 - footLift], [footX - 18 + j * 14, 3 - footLift], [footX - 11 + j * 14, -8 - footLift]], '#f4f5e9');
    }
    const torso = c.createLinearGradient(-85, -200, 80, -45); torso.addColorStop(0, edge); torso.addColorStop(.23, fur); torso.addColorStop(1, dark);
    roundBox(c, -83, -201, 166, 150, 45, torso, dark, 5);
    oval(c, 0, -134, 55, 65, stone ? '#353236' : '#d7e8ef');
    if (stone) {
      for (let i = 0; i < 8; i++) {
        const xx = -55 + (i % 4) * 35, yy = -176 + Math.floor(i / 4) * 61;
        path(c, [[xx, yy], [xx + 22, yy - 10], [xx + 34, yy + 12], [xx + 19, yy + 37], [xx - 5, yy + 26]], '#4f4743', '#c8884477', 2);
      }
    } else for (let i = 0; i < 9; i++) {
      const xx = -70 + i * 17;
      path(c, [[xx - 13, -196], [xx + 2, -220 - (i % 3) * 5], [xx + 8, -188]], '#d5e6ee');
    }
    for (const side of [-1, 1]) {
      const shoulderX = side * 79, shoulderY = -177;
      let fistX = side * (stone ? 94 : 100) + (stone ? 0 : drive * 27);
      let fistY = stone ? -76 + drive * 68 - load * 83 : -102 + drive * 25 - load * 22;
      if (walking) { fistX += Math.sin(stride + side) * 8; fistY += Math.sin(stride + side * Math.PI * .5) * 13; }
      if (active && emote) {
        if (open) { fistX = side * 115; fistY = -195 - Math.sin(gesture * Math.PI) * 25; }
        else if (emote.kind === 'beckon' && side > 0) { fistX = 99 - Math.sin(gesture * TAU * 2) * 19; fistY = -151; }
        else if (emote.kind === 'sniff') { fistX = side * 58; fistY = -166 - Math.sin(gesture * Math.PI) * 14; }
        else fistY += Math.sin(gesture * TAU + side) * 18;
      }
      c.strokeStyle = dark; c.lineWidth = 55; c.lineCap = 'round';
      c.beginPath(); c.moveTo(shoulderX, shoulderY); c.lineTo(side * 105, (shoulderY + fistY) / 2); c.lineTo(fistX, fistY); c.stroke();
      c.strokeStyle = fur; c.lineWidth = 44; c.stroke();
      roundBox(c, fistX - 29, fistY - 25, 58, 51, stone ? 12 : 23, fur, edge, 3);
      if (!stone) for (let j = 0; j < 3; j++) path(c, [[fistX - 19 + j * 17, fistY + 17], [fistX - 15 + j * 17, fistY + 38], [fistX - 6 + j * 17, fistY + 18]], '#f7f1da');
    }
    const faceY = -218;
    roundBox(c, -46, faceY - 31, 97, 74, stone ? 15 : 33, fur, dark, 4);
    if (!stone) for (const side of [-1, 1]) path(c, [[side * 31, faceY - 25], [side * 65, faceY - 70], [side * 48, faceY - 9]], '#e9e8d3', '#708697', 2);
    path(c, [[-35, faceY - 9], [-5, faceY - 2], [-6, faceY + 9], [-31, faceY + 2]], dark);
    path(c, [[8, faceY - 2], [39, faceY - 12], [36, faceY + 2], [11, faceY + 9]], dark);
    oval(c, -19, faceY + 2, 7, 4, accent); oval(c, 25, faceY + 2, 7, 4, accent);
    oval(c, 7, faceY + 15, 19, 11, dark);
    if (open) { oval(c, 6, faceY + 31, 23, 14, '#17131a'); path(c, [[-10, faceY + 23], [-3, faceY + 37], [3, faceY + 23], [13, faceY + 23], [19, faceY + 37], [24, faceY + 23]], '#fff0d2'); }
    else { c.strokeStyle = dark; c.lineWidth = 3; c.beginPath(); c.moveTo(-15, faceY + 31); c.quadraticCurveTo(7, faceY + 26, 30, faceY + 30); c.stroke(); }
    if (!stone) for (const side of [-1, 1]) path(c, [[side * 24, faceY + 20], [side * 29, faceY + 50], [side * 36, faceY + 20]], '#fff1d7');
    else {
      c.strokeStyle = accent; c.lineWidth = 2;
      for (const side of [-1, 1]) { c.beginPath(); c.moveTo(side * 15, -180); c.lineTo(side * 39, -146); c.lineTo(side * 25, -111); c.lineTo(side * 56, -80); c.stroke(); }
    }
  }

  drawScarab(c, f, open = this.mouthOpen(f)) {
    const alive = f.hp > 0;
    const moving = alive && f.phase === 'chase' && Math.hypot(f.vx || 0, f.vy || 0) > 8;
    const cycle = moving ? (f.walkTime || 0) * 1.6 : 0;
    const strike = f.phase === 'attack' ? Math.sin(clamp(1 - (f.phaseTimer || 0) / Math.max(.001, f.phaseDuration || .24), 0, 1) * Math.PI) : 0;
    const lunge = strike * 7;
    const leg = (index, far) => {
      const phase = cycle + index * 2.094 + (far ? Math.PI : 0);
      const step = moving ? Math.cos(phase) * 8 : 0;
      const lift = moving ? Math.max(0, Math.sin(phase)) * 5 : 0;
      const rootX = [-36, -7, 22][index] + lunge * .3;
      const rootY = far ? -30 : -22;
      const kneeX = rootX + [-18, 1, 24][index] + step * .55;
      const kneeY = far ? -39 - lift * .5 : -10 - lift;
      const footX = [-64, -3, 65][index] + step;
      const footY = (far ? -13 : 0) - lift;
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = '#101b19'; c.lineWidth = far ? 7 : 9;
      c.beginPath(); c.moveTo(rootX, rootY); c.lineTo(kneeX, kneeY); c.lineTo(footX, footY); c.stroke();
      c.strokeStyle = far ? '#6d6943' : '#b79b4c'; c.lineWidth = far ? 3.3 : 4.5;
      c.beginPath(); c.moveTo(rootX, rootY - 1); c.lineTo(kneeX, kneeY - 1); c.lineTo(footX, footY - 1); c.stroke();
      oval(c, kneeX, kneeY, far ? 3.4 : 4.5, far ? 3 : 4, far ? '#8c844a' : '#ddbd61');
      path(c, [[footX - 3, footY], [footX + 5, footY + 1], [footX + 7, footY - 3]], '#d3bf7d');
    };
    for (let i = 0; i < 3; i++) leg(i, true);
    c.save(); c.translate(lunge, 0);
    const image = this.expressionImage('scarab', open), rect = this.scarabRect;
    if (image && rect) {
      const width = 125, height = width * rect.h / rect.w;
      c.drawImage(image, rect.x, rect.y, rect.w, rect.h, -63, -18 - height, width, height);
    } else {
      const shell = c.createLinearGradient(-55, -60, 35, -18);
      shell.addColorStop(0, '#c8ad55'); shell.addColorStop(.3, '#557e65'); shell.addColorStop(.65, '#234437'); shell.addColorStop(1, '#111f1c');
      oval(c, -17, -37, 43, 25, shell, -.08);
      c.strokeStyle = '#cead59'; c.lineWidth = 2.4; c.beginPath(); c.ellipse(-17, -37, 39, 22, -.08, 0, TAU); c.stroke();
      c.beginPath(); c.moveTo(-53, -38); c.quadraticCurveTo(-10, -45, 20, -35); c.stroke();
      for (const xx of [-38, -18, 3]) { c.beginPath(); c.moveTo(xx, -55); c.quadraticCurveTo(xx + 8, -36, xx + 2, -18); c.stroke(); }
      oval(c, 25, -34, 23, 20, '#183d31'); oval(c, 42, -32, 19, 16, '#202c25');
      path(c, [[28, -45], [37, -51], [51, -39], [47, -33]], '#ae9447', '#e6ce78', 1);
      oval(c, 48, -36, 4, 3, '#ffb740');
      c.strokeStyle = '#c5a85a'; c.lineWidth = 5;
      for (const side of [-1, 1]) { c.beginPath(); c.moveTo(48, -30 + side * 5); c.quadraticCurveTo(69, -30 + side * (open ? 16 : 6), 64, -28 + side * (open ? 2 : .4)); c.stroke(); }
    }
    if (f.phase === 'windup' || strike > .2) {
      c.strokeStyle = f.phase === 'windup' ? '#e6c469aa' : '#ffe7a5'; c.lineWidth = 2;
      c.beginPath(); c.arc(52, -29, 15 + strike * 5, -.8, .75); c.stroke();
      if (strike > .2) { c.beginPath(); c.moveTo(56, -40); c.lineTo(73, -34); c.moveTo(56, -18); c.lineTo(73, -24); c.stroke(); }
    }
    c.restore();
    for (let i = 0; i < 3; i++) leg(i, false);
  }

  drawFighter(c, f, state) {
    if (f.phase === 'dropWarning') return;
    const hero = f.isHero, alive = f.hp > 0 || hero;
    const slamming = hero && !!f.slamActive;
    const giant = f.type === 'golem' || f.type === 'behemoth';
    const spinKicking = hero && !!f.spinKickActive;
    const punchPhase = hero && !spinKicking && !slamming ? (f.punchPhase || 'idle') : 'idle';
    const phaseProgress = 1 - clamp((f.punchPhaseTime || 0) / Math.max(.001, f.punchPhaseDuration || 1), 0, 1);
    const punching = hero && (punchPhase === 'impact' || (punchPhase === 'recovery' && phaseProgress < .32));
    const enemyPose = !hero && this.enemyStrikePose(f);
    const conf = SETTINGS[punching ? 'punch' : f.type] || SETTINGS.hyena;
    const activeRage = hero && f.rageTime > 0;
    const activePower = hero && (f.powerTime > 0 ? (f.activePower || state.activePower) : activeRage ? 'rage' : '');
    const openMouth = this.mouthOpen(f, state);
    const lift = Math.max(0, f.z || 0);
    const speed = Math.hypot(f.vx || 0, f.vy || 0);
    const attacking = hero ? slamming || spinKicking || punchPhase !== 'idle' : !!enemyPose || ['windup', 'attack', 'airborne'].includes(f.phase);
    const grounded = lift <= 0 && alive;
    const moving = grounded && !attacking && (f.dodgeTimer || 0) <= 0 && speed > 8;
    const stride = moving ? clamp(speed / (hero ? 245 : 160), 0, 1) : 0;
    const facing = (slamming ? f.slamFacing : spinKicking ? f.spinKickFacing : attacking ? (hero ? f.punchFacing : f.attackFacing) : f.facing) || f.facing || 1;
    const y = f.y - lift;
    const settle = grounded ? clamp((f.landingTimer || 0) / .24, 0, 1) : 0;
    // Body proportions remain constant. Motion comes from weight transfer,
    // knee articulation, a planted attack stance and the engine's gravity.
    let bodyLean = clamp((f.vx || 0) / 290, -1, 1) * facing * .016;
    let bodyX = 0, bodyY = settle * 3.5;
    if (hero && punchPhase === 'windup') {
      const anticipation = phaseProgress * phaseProgress;
      bodyLean = -.032 * anticipation; bodyX = -3.5 * anticipation;
    } else if (hero && punchPhase === 'impact') {
      bodyLean = .039 * (1 - phaseProgress * .25); bodyX = 5.5 * (1 - phaseProgress * .2);
    } else if (hero && punchPhase === 'recovery') {
      const recover = 1 - phaseProgress;
      bodyLean = .025 * recover; bodyX = 3.5 * recover;
    }
    if (!hero && f.phase === 'windup') {
      const windupProgress = 1 - clamp((f.phaseTimer || 0) / Math.max(.001, f.phaseDuration || 1), 0, 1);
      const load = Math.sin(windupProgress * Math.PI * .5);
      bodyLean = (f.attackKind === 'kick' ? -.065 : f.comboIndex === 1 ? -.032 : -.045) * load;
      bodyX = -3 * load; bodyY += (f.attackKind === 'leap' ? 5 : f.comboIndex === 1 ? 3.5 : 2) * load;
    }
    else if (!hero && f.attackTimer > 0) { bodyLean = .028; bodyX = 2.5; }
    if (!hero && f.phase === 'chase') {
      const sideStep = clamp(f.stanceOffset || 0, -1, 1);
      bodyLean += sideStep * .017; bodyX += sideStep * 1.8;
      // Knee bend follows the real lateral step instead of a floating idle bob.
      bodyY += Math.abs(sideStep) * 1.4;
    }
    if (f.hurtTimer > 0) { bodyLean -= .025; bodyX -= 1.8; }
    if (lift > 0) { bodyLean += (f.verticalVelocity || 0) > 0 ? -.018 : .018; bodyY = f.pendingSlam ? 3 : 0; }
    if (f.dodgeTimer > 0) { bodyLean += .045; bodyY += 3; }
    if (settle > 0) bodyLean -= settle * .018;
    let alpha = 1, deathRotate = 0;
    if (!alive) {
      const progress = 1 - clamp((f.deadTimer || 0) / .65, 0, 1);
      alpha = 1 - progress; deathRotate = facing * progress * .9;
    }
    if (activePower) this.drawPowerAura(c, f, activePower);
    if (f.type === 'boss' && alive) {
      const glow = c.createRadialGradient(f.x, y - 88 * FIGHTER_SCALE, 45, f.x, y - 88 * FIGHTER_SCALE, 150 * FIGHTER_SCALE);
      glow.addColorStop(0, '#ff713319'); glow.addColorStop(1, '#ff713300');
      c.fillStyle = glow; c.fillRect(f.x - 150 * FIGHTER_SCALE, y - 238 * FIGHTER_SCALE, 300 * FIGHTER_SCALE, 300 * FIGHTER_SCALE);
    }
    c.save(); c.translate(f.x, y); c.rotate(deathRotate); c.scale(FIGHTER_SCALE, FIGHTER_SCALE); c.globalAlpha = alpha;
    if (slamming) {
      c.scale(facing, 1);
      this.drawSlam(c, f, activeRage, openMouth);
    } else if (spinKicking) {
      c.scale(facing, 1);
      this.drawSpinKick(c, f, activeRage, openMouth);
    } else if (f.type === 'scarab') {
      c.scale(facing, 1);
      this.drawScarab(c, f, openMouth);
    } else if (giant) {
      c.scale(facing * conf.facing, 1);
      this.drawGiant(c, f, conf, openMouth);
    } else if (enemyPose && this.images.enemyAttacks && this.attackAtlas.length) {
      c.scale(facing, 1);
      if (!this.drawEnemyStrike(c, f, conf, enemyPose, openMouth)) this.drawAnimal(c, { ...f, mouthOpen: openMouth });
    } else if (enemyPose) {
      // Distinct limb motion remains available if the optional pose sheet
      // cannot load; the arena and normal fighter art remain independent.
      c.scale(facing, 1);
      this.drawAnimal(c, { ...f, attackTimer: .25, mouthOpen: openMouth });
    } else if (this.images.fighters && this.atlas.length && this.expressionImage('fighters', openMouth)) {
      const image = this.expressionImage('fighters', openMouth);
      const body = this.spriteMetrics(conf, hero, punching);
      const legs = hero ? this.spriteMetrics(SETTINGS.hero, true) : body;
      c.scale(facing * conf.facing, 1);
      if (activeRage && !this.reduceMotion && (moving || punching || lift > 0)) {
        c.save();
        for (let i = 2; i > 0; i--) {
          c.globalAlpha = alpha * (.11 - i * .03);
          c.drawImage(image, body.rect.x, body.rect.y, body.rect.w, body.rect.h,
            -body.width * body.anchor - i * 10, -body.height, body.width, body.height);
        }
        c.restore();
      }
      const articulated = punching || stride > 0 || Math.abs(bodyLean) > .002 || Math.abs(bodyX) > .1 || bodyY > .1;
      if (articulated) this.drawSpriteLegs(c, legs, f, stride, bodyY, image);
      c.save();
      // Only the upper body runs the glow filter, not each leg strip. A
      // resting fighter uses one complete sprite and has no artificial seam.
      if (activeRage || f.hurtTimer > .10) {
        c.shadowColor = f.hurtTimer > .10 ? (hero ? '#ff786c' : '#fff2b7') : '#ffd679';
        c.shadowBlur = activeRage ? 18 : 12;
      }
      if (articulated) this.drawSpriteBody(c, body, hero ? bodyLean : bodyLean * conf.facing, hero ? bodyX : bodyX * conf.facing, bodyY, image);
      else c.drawImage(image, body.rect.x, body.rect.y, body.rect.w, body.rect.h,
        -body.width * body.anchor, -body.height, body.width, body.height);
      c.restore();
      if (activeRage) {
        c.save(); c.translate(bodyX, bodyY); this.drawChargedFists(c, punching); c.restore();
      }
    } else {
      c.scale(facing, 1);
      if (hero) this.drawGorilla(c, { ...f, attackTimer: punching ? 1 : 0, mouthOpen: openMouth }, activeRage);
      else this.drawAnimal(c, { ...f, mouthOpen: openMouth });
    }
    c.restore();
    if (!hero && alive && ((f.freezeTime || 0) > 0 || (f.slowFactor != null && f.slowFactor < 1))) this.drawFrozenShell(c, f, conf);
    if (!hero && alive) {
      if (f.type === 'boss') { crown(c, f.x, y - conf.height * FIGHTER_SCALE - 3, 51 * FIGHTER_SCALE, true); if (lift < 280) this.drawEnemyHealth(c, f, conf, true); }
      else if (giant && lift < 280) this.drawEnemyHealth(c, f, conf, true);
      else if (lift < 280 && (f.hp < f.maxHp || f.phase === 'windup')) this.drawEnemyHealth(c, f, conf, false);
    }
  }

  drawEnemyHealth(c, f, conf, boss) {
    const width = boss ? 125 : 55;
    const top = f.y - (f.z || 0) - conf.height * FIGHTER_SCALE;
    c.save(); c.translate(f.x, Math.max(92, top - (boss ? 32 : 13) * FIGHTER_SCALE)); c.scale(FIGHTER_SCALE, FIGHTER_SCALE);
    roundBox(c, -width / 2 - 2, -2, width + 4, boss ? 12 : 8, 4, '#130c0bd9', boss ? '#e0b04d' : '#ffffff20');
    const ratio = clamp(f.hp / f.maxHp, 0, 1);
    if (ratio > 0) roundBox(c, -width / 2, 0, width * ratio, boss ? 8 : 4, 2, boss ? '#f46c4a' : '#f1ad56');
    if (boss) {
      c.font = '800 11px system-ui, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ffe1a2';
      const name = conf.name || 'BARON BRISTLE';
      c.strokeStyle = '#1d0b0a'; c.lineWidth = 4; c.strokeText(name, 0, -7); c.fillText(name, 0, -7);
    }
    c.restore();
  }

  drawTelegraph(c, e) {
    const boss = e.type === 'boss' || e.type === 'golem' || e.type === 'behemoth';
    const target = e.attackTarget || e;
    const x = target.x ?? e.x, y = target.y ?? e.y;
    const aerial = e.phase === 'dropWarning' || e.phase === 'airborne' || e.attackKind === 'leap';
    const interrupted = e.airKind === 'stunned';
    const radius = Math.max(1, aerial ? (e.landingRadius || e.telegraphRadius || 150) : (e.telegraphRadius || (boss ? 170 : 52) * FIGHTER_SCALE));
    const progress = e.phase === 'airborne'
      ? clamp((e.airTime || 0) / Math.max(.001, e.airDuration || 1), 0, 1)
      : 1 - clamp((e.phaseTimer ?? .5) / (e.phaseDuration || e.windupTime || (boss ? 1.1 : .55)), 0, 1);
    c.save(); c.translate(x, y); c.scale(1, .48);
    c.beginPath(); c.arc(0, 0, radius, 0, TAU);
    c.fillStyle = interrupted ? '#cab99b0f' : `rgba(255,82,54,${.08 + progress * .12})`; c.fill();
    c.strokeStyle = interrupted ? '#cab99b77' : aerial ? '#ff9970' : boss ? '#ff795a' : '#ffb57b99'; c.lineWidth = aerial ? 4 : boss ? 3 : 2;
    c.setLineDash(aerial || boss ? [12, 7] : [5, 5]); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.arc(0, 0, Math.max(1, radius * progress), 0, TAU); c.strokeStyle = interrupted ? '#cab99b55' : '#ff9c57aa'; c.lineWidth = 3; c.stroke();
    if (aerial) {
      c.strokeStyle = interrupted ? '#cab99b88' : '#ffe0ab'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(-radius * .35, 0); c.lineTo(radius * .35, 0); c.moveTo(0, -radius * .35); c.lineTo(0, radius * .35); c.stroke();
    }
    c.restore();
    if (aerial && !interrupted) {
      const label = e.attackKind === 'drop' ? 'SKY DROP' : 'LEAP';
      const labelY = y - radius * .48 - 23;
      c.save(); c.textAlign = 'center'; c.font = '900 23px system-ui, sans-serif';
      roundBox(c, x - 78, labelY - 22, 156, 31, 6, '#311715dd', '#ffaf7188', 1.5);
      c.fillStyle = '#ffe6b6'; c.fillText(label, x, labelY + 1);
      c.strokeStyle = '#ffc58e'; c.lineWidth = 4; c.lineJoin = 'round';
      const pulse = this.reduceMotion ? 0 : Math.sin(this.clock * 10) * 3;
      c.beginPath(); c.moveTo(x - 11, labelY + 17 + pulse); c.lineTo(x, labelY + 27 + pulse); c.lineTo(x + 11, labelY + 17 + pulse); c.stroke();
      c.restore();
    } else if (boss) {
      const textY = Math.max(100, e.y - (SETTINGS[e.type] || SETTINGS.boss).height * FIGHTER_SCALE - 25);
      c.save(); c.font = '900 44px system-ui, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ffe29b'; c.strokeStyle = '#571b13'; c.lineWidth = 5;
      c.strokeText('!', e.x, textY); c.fillText('!', e.x, textY); c.restore();
    }
  }

  drawPickup(c, p) {
    const t = this.clock;
    const bob = Math.sin(t * 4 + p.id) * 4;
    const fading = p.life != null && p.life < 2 && Math.sin(t * 12) < 0;
    c.save(); c.globalAlpha = fading ? .4 : 1;
    const glow = c.createRadialGradient(p.x, p.y - 10, 0, p.x, p.y - 10, 32);
    glow.addColorStop(0, '#fcea7b4a'); glow.addColorStop(1, '#fcea7b00');
    c.fillStyle = glow; c.fillRect(p.x - 32, p.y - 42, 64, 64);
    oval(c, p.x, p.y + 5, 17, 5, '#100b0b6b');
    c.translate(p.x, p.y - 12 + bob); c.rotate(-.25);
    c.beginPath(); c.moveTo(-15, -7); c.quadraticCurveTo(-14, 15, 7, 12); c.quadraticCurveTo(20, 10, 22, -9); c.quadraticCurveTo(15, 3, 1, 1); c.quadraticCurveTo(-9, 0, -15, -7);
    c.fillStyle = '#ffd747'; c.fill(); c.strokeStyle = '#af791d'; c.lineWidth = 1.5; c.stroke();
    c.beginPath(); c.moveTo(-11, -2); c.quadraticCurveTo(1, 13, 16, 0); c.strokeStyle = '#fff192'; c.lineWidth = 2; c.stroke();
    roundBox(c, 19, -13, 4, 6, 1, '#795f30');
    c.restore();
  }

  drawRageAura(c, hero) {
    const t = this.reduceMotion ? 0 : this.clock;
    const pulse = 1 + Math.sin(t * 7) * .04;
    const x = 0, y = 0, floor = (hero.z || 0) / FIGHTER_SCALE;
    c.save(); c.translate(hero.x, hero.y - (hero.z || 0)); c.scale(FIGHTER_SCALE, FIGHTER_SCALE); c.globalCompositeOperation = 'screen';
    const g = c.createRadialGradient(x, y - 100, 15, x, y - 100, 205);
    g.addColorStop(0, '#ffe78d18'); g.addColorStop(.47, '#ff833533'); g.addColorStop(.76, '#ff552616'); g.addColorStop(1, '#ff822c00');
    c.fillStyle = g; c.fillRect(x - 210, y - 310, 420, 420);
    c.strokeStyle = '#ffce69a8'; c.lineWidth = 3;
    c.beginPath(); c.ellipse(x, floor, 110 * pulse, 26 * pulse, 0, 0, TAU); c.stroke();
    c.lineWidth = 1.5; c.strokeStyle = '#fff0b6a0';
    c.beginPath(); c.ellipse(x, floor, 120 * pulse, 30 * pulse, 0, .3 + t, 2.7 + t); c.stroke();
    for (let i = 0; i < 12; i++) {
      const angle = i * TAU / 12;
      const sway = Math.sin(t * 8 + i * 2.3) * 9;
      const xx = x + Math.cos(angle) * (80 + sway);
      const yy = y - 90 + Math.sin(angle) * 125;
      const flame = 19 + (1 + Math.sin(t * 7 + i * 1.9)) * 14;
      path(c, [[xx - 8, yy + 23], [xx + sway * .4, yy - flame], [xx + 8, yy + 15]], i % 2 ? '#ff8d2d42' : '#ffdf7650');
    }
    c.shadowColor = '#ffcc64'; c.shadowBlur = 12;
    for (let i = 0; i < 5; i++) {
      const side = i % 2 ? -1 : 1;
      const xx = x + side * (65 + i * 8);
      const top = y - 213 + i * 16;
      c.beginPath(); c.moveTo(xx, top);
      for (let j = 1; j < 6; j++) {
        const zig = Math.sin(i * 13 + j * 8 + t * 13) * 11;
        c.lineTo(xx + zig + (j % 2 ? 8 : -8), top + j * 28);
      }
      c.strokeStyle = i % 2 ? '#fff3bcbb' : '#ffb73aab'; c.lineWidth = i % 2 ? 1.5 : 2.3; c.stroke();
    }
    c.shadowBlur = 0;
    for (let i = 0; i < 16; i++) {
      const xx = x + Math.sin(i * 2.63) * 112;
      const yy = y - ((t * (60 + i % 4 * 14) + i * 31) % 250);
      star(c, xx, yy, 2.2 + (i % 3), 4, '#ffca61b5', i + t * .7);
    }
    c.restore();
  }

  drawPowerAura(c, hero, power) {
    if (power === 'rage') { this.drawRageAura(c, hero); return; }
    const art = POWER_ART[power];
    if (!art) return;
    const t = this.reduceMotion ? 0 : this.clock, lift = hero.z || 0;
    c.save(); c.translate(hero.x, hero.y - lift); c.globalCompositeOperation = 'screen';
    const glow = c.createRadialGradient(0, -210, 30, 0, -210, 280);
    glow.addColorStop(0, art.color + '10'); glow.addColorStop(.65, art.color + '17'); glow.addColorStop(1, art.color + '00');
    c.fillStyle = glow; c.fillRect(-300, -500, 600, 580);
    c.strokeStyle = art.color + 'a0'; c.lineWidth = 3;
    c.beginPath(); c.ellipse(0, lift, 210, 48, 0, 0, TAU); c.stroke();
    if (power === 'thunder') {
      for (let side of [-1, 1]) for (let i = 0; i < 2; i++) {
        const xx = side * (142 + i * 27);
        c.beginPath(); c.moveTo(xx, -405 + i * 35);
        for (let j = 1; j <= 7; j++) c.lineTo(xx + Math.sin(t * 21 + j * 4.7 + i) * 22, -405 + i * 35 + j * 48);
        c.strokeStyle = i ? '#d5faff' : '#69cfff'; c.lineWidth = i ? 2 : 4; c.stroke();
      }
    } else if (power === 'frost') {
      for (let i = 0; i < 10; i++) {
        const a = i * TAU / 10 + t * .2, xx = Math.cos(a) * 188, yy = lift + Math.sin(a) * 35;
        path(c, [[xx - 10, yy], [xx - 5, yy - 31], [xx + 4, yy - 52 - i % 3 * 9], [xx + 12, yy - 16], [xx + 8, yy]], '#a2e9ff25', '#d6f9ffa0', 1.5);
      }
      for (let i = 0; i < 14; i++) star(c, Math.sin(i * 2.34 + t * .2) * 205, -((i * 37 + t * 20) % 430), 4 + i % 3, 6, '#d5f8ff99', t * .2);
    } else if (power === 'meteor') {
      const punching = hero.punchPhase === 'impact';
      const facing = hero.punchFacing || hero.facing || 1;
      for (const [xx, yy, r] of punching ? [[-88, -236, 42], [212, -290, 55]] : [[-52, -222, 46], [132, -220, 48]]) {
        const x = xx * facing;
        const fire = c.createRadialGradient(x, yy, 4, x, yy, r * 1.5);
        fire.addColorStop(0, '#fff5b7bb'); fire.addColorStop(.4, '#ffb85477'); fire.addColorStop(1, '#ff562500');
        c.fillStyle = fire; c.fillRect(x - r * 1.5, yy - r * 1.5, r * 3, r * 3);
        for (let i = 0; i < 5; i++) {
          const ox = (i - 2) * 13, tip = 35 + Math.sin(t * 14 + i) * 12;
          path(c, [[x + ox - 8, yy + 13], [x + ox + 4, yy - tip - r * .4], [x + ox + 10, yy + 13]], i % 2 ? '#ffe0986b' : '#ff8b4d70');
        }
      }
    } else if (power === 'titan') {
      const shield = Math.max(0, hero.shield || 0);
      c.globalAlpha = shield > 0 ? .8 : .35;
      const radius = 240, centerY = -213;
      const points = Array.from({ length: 6 }, (_, i) => [Math.cos(i * TAU / 6 - Math.PI / 6) * radius, centerY + Math.sin(i * TAU / 6 - Math.PI / 6) * radius]);
      path(c, points, '#ffe4a10c', '#ffe8a6cc', 4);
      for (let i = 0; i < 6; i++) {
        const [x1, y1] = points[i], [x2, y2] = points[(i + 1) % 6];
        c.beginPath(); c.moveTo(x1 * .91, centerY + (y1 - centerY) * .91); c.lineTo(x2 * .91, centerY + (y2 - centerY) * .91); c.strokeStyle = '#fff3bf66'; c.lineWidth = 1.5; c.stroke();
        oval(c, x1, y1, 5, 5, '#fff2bc');
      }
      crown(c, 0, -434, 45, false);
    }
    c.restore();
  }

  drawFrozenShell(c, f, conf) {
    const frozen = (f.freezeTime || 0) > 0, width = conf.width * FIGHTER_SCALE * .72;
    const top = f.y - (f.z || 0) - conf.height * FIGHTER_SCALE;
    c.save(); c.translate(f.x, f.y - (f.z || 0));
    c.globalAlpha = frozen ? .75 : .32;
    for (let i = 0; i < 7; i++) {
      const xx = (i / 6 - .5) * width;
      const height = frozen ? conf.height * FIGHTER_SCALE * (.24 + (i % 3) * .13) : 35 + i % 3 * 12;
      path(c, [[xx - 16, 0], [xx - 12, -height * .6], [xx + 3, -height], [xx + 17, -height * .65], [xx + 15, 0]], '#a7e9ff20', '#bbedffa0', 1.5);
    }
    if (frozen) {
      c.strokeStyle = '#dbfaff99'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(-width * .2, -55); c.lineTo(-width * .08, -140); c.lineTo(width * .15, -185); c.stroke();
      c.font = '800 15px system-ui, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#d9f8ff'; c.fillText('FROZEN', 0, Math.max(-f.y + 110, top - f.y - 10));
    }
    c.restore();
  }

  drawPowerEffects(c, dt) {
    for (const effect of this.powerEffects) {
      const p = clamp(1 - effect.life / effect.maxLife, 0, 1);
      const art = POWER_ART[effect.power] || POWER_ART.rage;
      c.save(); c.globalAlpha = clamp(effect.life / effect.maxLife * 1.3, 0, 1);
      if (effect.power === 'thunder') {
        const sx = effect.x, sy = effect.y, tx = effect.targetX, ty = effect.targetY - 140;
        const points = Array.from({ length: 9 }, (_, i) => {
          const q = i / 8, jiggle = i === 0 || i === 8 ? 0 : Math.sin(i * 7.3 + Math.floor(p * 8)) * 23;
          return [mix(sx, tx, q) + jiggle * .4, mix(sy, ty, q) + jiggle];
        });
        c.lineJoin = 'miter'; c.shadowColor = '#74dcff'; c.shadowBlur = 13;
        path(c, points, null, '#50cfff', 6); path(c, points, null, '#edfcff', 2.2);
        star(c, tx, ty, 26 * (1 - p) + 5, 6, '#c7f5ff', p);
      } else if (effect.power === 'meteor') {
        const q = Math.min(1, p / .70), tx = effect.targetX, ty = effect.targetY - 10;
        const xx = tx - (1 - q) * 170, yy = ty - (1 - q) * 520;
        path(c, [[xx - 23, yy + 10], [xx - 130, yy - 300], [xx + 17, yy - 20]], '#ffb16d55');
        const heat = c.createRadialGradient(xx, yy, 4, xx, yy, 48); heat.addColorStop(0, '#fff3bd'); heat.addColorStop(.45, '#ff994b'); heat.addColorStop(1, '#ff522400');
        c.fillStyle = heat; c.fillRect(xx - 48, yy - 48, 96, 96);
        oval(c, xx, yy, 15, 21, '#ffdf99', -.35);
        if (p > .7) { c.strokeStyle = '#ffd18b'; c.lineWidth = 5 * (1 - p) + 1; c.beginPath(); c.ellipse(tx, ty, effect.radius * (p - .7) / .3, effect.radius * (p - .7) / .3 * .28, 0, 0, TAU); c.stroke(); }
      } else if (effect.power === 'frost') {
        for (let i = 0; i < 9; i++) {
          const a = i * TAU / 9, xx = effect.targetX + Math.cos(a) * effect.radius * p, yy = effect.targetY + Math.sin(a) * effect.radius * .35 * p;
          star(c, xx, yy - p * 25, 5 + (1 - p) * 16, 6, art.color, p * .3);
        }
      } else if (effect.power === 'titan') {
        const radius = 25 + p * effect.radius;
        path(c, Array.from({ length: 6 }, (_, i) => [effect.targetX + Math.cos(i * TAU / 6) * radius, effect.targetY - 170 + Math.sin(i * TAU / 6) * radius]), null, '#ffe2a2', 4 * (1 - p) + 1);
      }
      c.restore(); effect.life -= dt;
    }
    this.powerEffects = this.powerEffects.filter(effect => effect.life > 0);
  }

  drawChargedFists(c, punching) {
    c.save(); c.globalCompositeOperation = 'screen'; c.shadowBlur = 0;
    const fists = punching ? [[-44, -118, 23], [106, -145, 32]] : [[-26, -111, 24], [66, -110, 25]];
    for (const [x, y, radius] of fists) {
      const glow = c.createRadialGradient(x, y, 3, x, y, radius);
      glow.addColorStop(0, '#fff2b965'); glow.addColorStop(.5, '#ffc4563a'); glow.addColorStop(1, '#ffab2a00');
      c.fillStyle = glow; c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      c.strokeStyle = '#ffe7a4b0'; c.lineWidth = 1.6;
      c.beginPath(); c.arc(x, y, radius * .64, -.8, 1.6); c.stroke();
    }
    c.restore();
  }

  drawImageProportional(c, image, source, target, zoom = 1, cover = false) {
    // One uniform scale on both axes: portraits and eyes can never flatten.
    const fit = (cover ? Math.max : Math.min)(target.w / source.w, target.h / source.h) * zoom;
    const dw = source.w * fit, dh = source.h * fit;
    const dx = target.x + (target.w - dw) / 2, dy = target.y + (target.h - dh) / 2;
    c.save(); c.beginPath(); c.rect(target.x, target.y, target.w, target.h); c.clip();
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(image, source.x, source.y, source.w, source.h, dx, dy, dw, dh);
    c.restore();
  }

  drawRageCinematic(c, state) {
    const { width: w, height: h } = this.viewport;
    const duration = Math.max(.1, state.cinematicDuration || 1.9);
    const p = clamp(1 - (state.cinematicTime || 0) / duration, 0, 1);
    const time = p * duration, motion = this.reduceMotion ? 0 : 1;
    const portrait = this.images.ragePortrait;
    c.save(); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#10080b'; c.fillRect(0, 0, w, h);
    const bg = c.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#2d0a0c'); bg.addColorStop(.45, '#291015'); bg.addColorStop(1, '#100b13');
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    const bloom = c.createRadialGradient(w * .36, h * .42, 5, w * .36, h * .42, h * .82);
    bloom.addColorStop(0, '#d880342b'); bloom.addColorStop(.7, '#a8321e14'); bloom.addColorStop(1, '#a8321e00');
    c.fillStyle = bloom; c.fillRect(0, 0, w, h);

    // Speed lines live behind the portrait and type, never across the face.
    const focusX = w * .36, focusY = h * .48, outside = Math.hypot(w, h);
    for (let i = 0; i < (this.reduceMotion ? 16 : 40); i++) {
      const angle = i * 2.39996;
      const variation = .5 + Math.sin(i * 11.43) * .5;
      const inside = outside * (.32 + variation * .22 + motion * ((time * .30 + i * .13) % .25));
      c.beginPath(); c.moveTo(focusX + Math.cos(angle) * inside, focusY + Math.sin(angle) * inside);
      c.lineTo(focusX + Math.cos(angle) * outside, focusY + Math.sin(angle) * outside);
      c.strokeStyle = i % 5 ? '#df934b20' : '#ffdb9342'; c.lineWidth = i % 6 ? 1 : 2; c.stroke();
    }

    const portraitBox = { x: w * .025, y: h * .055, w: w * .52, h: h * .88 };
    if (portrait) {
      const ux = portrait.naturalWidth / 1024, uy = portrait.naturalHeight / 1536;
      const source = { x: 190 * ux, y: 55 * uy, w: 660 * ux, h: 810 * uy };
      // Keep the entire crown, roaring face and cape collar. A restrained
      // uniform push-in gives impact without changing the facial anatomy.
      this.drawImageProportional(c, portrait, source, portraitBox, 1 + motion * p * .045);
      const eyeSource = { x: 335 * ux, y: 330 * uy, w: 390 * ux, h: 100 * uy };
      const eyeAspect = eyeSource.w / eyeSource.h;
      const eyeH = Math.min(h * .20, w * .38 / eyeAspect), eyeW = eyeH * eyeAspect;
      const eyeBox = { x: w * .585 + (w * .38 - eyeW) / 2, y: h * .145, w: eyeW, h: eyeH };
      c.fillStyle = '#0b070a'; c.fillRect(eyeBox.x - 3, eyeBox.y - 3, eyeBox.w + 6, eyeBox.h + 6);
      this.drawImageProportional(c, portrait, eyeSource, eyeBox, 1 + motion * p * .03, true);
      c.strokeStyle = '#d2a05a'; c.lineWidth = Math.max(1, h * .002);
      c.beginPath(); c.moveTo(eyeBox.x, eyeBox.y - 2); c.lineTo(eyeBox.x + eyeBox.w, eyeBox.y - 2); c.stroke();
      c.strokeStyle = '#7e3a2c'; c.beginPath(); c.moveTo(eyeBox.x, eyeBox.y + eyeBox.h + 2); c.lineTo(eyeBox.x + eyeBox.w, eyeBox.y + eyeBox.h + 2); c.stroke();
    } else if (this.images.fighters && this.atlas[0]) {
      // Missing optional art keeps the original hero at his true proportions.
      this.drawImageProportional(c, this.images.fighters, this.atlas[0], portraitBox);
    } else {
      const fit = Math.min(portraitBox.w / 240, portraitBox.h / 240);
      c.save(); c.translate(portraitBox.x + portraitBox.w / 2, portraitBox.y + portraitBox.h * .93); c.scale(fit, fit);
      this.drawGorilla(c, { attackTimer: 1, mouthOpen: true }, true); c.restore();
    }

    // The divider stays outside both the face and the title.
    path(c, [[w * .55, h * .12], [w * .533, h * .89]], null, '#edb76188', Math.max(1, h * .003));
    const titleProgress = this.reduceMotion ? 1 : clamp((p - .13) / .19, 0, 1);
    const titleX = w * .766 + (1 - titleProgress) * w * .014 * motion;
    c.save(); c.translate(titleX, h * .535); c.globalAlpha = .35 + titleProgress * .65;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.font = `800 ${Math.max(9, h * .025)}px system-ui, sans-serif`;
    c.fillStyle = '#e6bf82'; c.fillText(state.cinematicShow?.tagline || 'THE KING AWAKENS', 0, -h * .125, w * .40);
    const fontSize = Math.min(w * .084, h * .195);
    c.font = `italic 1000 ${fontSize}px Impact, "Arial Black", system-ui, sans-serif`;
    c.lineWidth = Math.max(3, h * .010); c.strokeStyle = '#1a0b11';
    c.strokeText('ROYAL', 0, 0); c.strokeText('RAGE', 0, h * .174);
    const gold = c.createLinearGradient(0, -fontSize * .5, 0, h * .26);
    gold.addColorStop(0, '#fff4d3'); gold.addColorStop(.48, '#ffd27a'); gold.addColorStop(1, '#dd8e3d');
    c.fillStyle = gold; c.fillText('ROYAL', 0, 0); c.fillText('RAGE', 0, h * .174);
    c.font = `800 ${Math.max(9, h * .025)}px system-ui, sans-serif`; c.fillStyle = '#d9b58d';
    c.fillText('MAXIMUM POWER', 0, h * .313);
    c.restore();

    const bar = h * .055;
    c.fillStyle = '#08070a'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    c.fillStyle = '#dfb678'; c.font = `800 ${Math.max(9, h * .021)}px system-ui, sans-serif`; c.textAlign = 'left';
    c.fillText('P4P  /  GORILLA SMASH', w * .025, bar * .68);
    c.textAlign = 'right'; c.fillStyle = '#a87d59'; c.fillText(`${state.cinematicShow?.personality || 'THE WARLORD'} · SHOW 1 / 3`, w * .975, h - bar * .34);
    // A single subtle amber impact, absent in reduced-motion mode.
    const flash = motion && p > .78 && p < .803 ? Math.sin((p - .78) / .023 * Math.PI) * .07 : 0;
    if (flash > 0) { c.fillStyle = `rgba(255,213,145,${flash})`; c.fillRect(0, 0, w, h); }
    if (p > .94) { c.fillStyle = `rgba(12,6,9,${(p - .94) / .06 * .45})`; c.fillRect(0, 0, w, h); }
    c.restore();
  }

  drawPowerCinematic(c, state) {
    const id = state.cinematicPower || 'rage';
    const variant = clamp(Math.floor(state.cinematicVariant || 0), 0, 2);
    const show = state.cinematicShow || POWER_SHOWS[id]?.[variant];
    const art = { ...(POWER_ART[id] || POWER_ART.rage), ...(show?.tagline ? { subtitle: show.tagline } : {}) };
    if (variant > 0 && Object.hasOwn(POWER_ART, id)) { this.drawAlternatePowerShow(c, state, id, variant, show); return; }
    if (id === 'rage' || !Object.hasOwn(POWER_ART, id)) { this.drawRageCinematic(c, state); return; }
    const { width: w, height: h } = this.viewport;
    const duration = Math.max(.1, state.cinematicDuration || 1.9);
    const p = clamp(1 - (state.cinematicTime || 0) / duration, 0, 1);
    const motion = this.reduceMotion ? 0 : 1, t = p * duration * motion;
    const image = this.images.powerCinematics;
    c.save(); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    const bg = c.createLinearGradient(0, 0, w, h);
    const colors = { thunder: ['#081b38', '#16425a', '#080c19'], frost: ['#071c2c', '#19424d', '#0c1c2a'], meteor: ['#290d11', '#542315', '#130c13'], titan: ['#1b1512', '#493b21', '#0f1115'] }[id];
    colors.forEach((color, i) => bg.addColorStop(i / 2, color));
    c.fillStyle = bg; c.fillRect(0, 0, w, h);

    const boxes = {
      thunder: { x: 0, y: h * .055, w, h: h * .89 },
      frost: { x: w * .025, y: h * .14, w: w * .65, h: h * .72 },
      meteor: { x: 0, y: h * .055, w: w * .79, h: h * .89 },
      titan: { x: w * .12, y: h * .055, w: w * .76, h: h * .89 },
    };
    const box = boxes[id];
    if (image) {
      const cw = image.naturalWidth / 2, ch = image.naturalHeight / 2;
      const source = { x: (art.cell % 2) * cw, y: Math.floor(art.cell / 2) * ch, w: cw, h: ch };
      // Each scene uses its own composition. Uniform cover/contain scaling
      // preserves the crown, snout and fists without stretching close-ups.
      c.save(); c.globalAlpha = .20; this.drawImageProportional(c, image, source, { x: 0, y: h * .055, w, h: h * .89 }, 1, true); c.restore();
      const zoom = id === 'meteor' || id === 'titan' ? 1 - p * .018 * motion : 1 - (1 - p) * .025 * motion;
      this.drawImageProportional(c, image, source, box, zoom, false);
    } else {
      const fit = Math.min(box.w / 340, box.h / 255);
      c.save(); c.translate(box.x + box.w * .44, box.y + box.h * .97); c.scale(fit, fit);
      this.drawGorilla(c, { attackTimer: id === 'meteor' ? 1 : 0, mouthOpen: id === 'thunder' || id === 'meteor' }, false); c.restore();
    }

    if (id === 'thunder') {
      // Thunder tears down from the sky in staggered vertical forks.
      const shade = c.createLinearGradient(w * .42, 0, w, 0);
      shade.addColorStop(0, '#05122600'); shade.addColorStop(1, '#031126ee'); c.fillStyle = shade; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        const xx = w * (.10 + i * .21), step = h / 8;
        c.beginPath(); c.moveTo(xx, h * .055);
        for (let j = 1; j <= 7; j++) c.lineTo(xx + Math.sin(i * 3 + j * 7.1 + Math.floor(t * 9)) * w * .021, h * .055 + j * step);
        c.strokeStyle = i % 2 ? '#cdf8ff88' : '#65cfff55'; c.lineWidth = i % 2 ? 2 : 3.5; c.stroke();
      }
      const cut = clamp((p - .17) / .12, 0, 1);
      c.fillStyle = '#bcf4ff'; c.fillRect(0, h * .25, w * cut, Math.max(1, h * .004));
      this.drawCinematicTitle(c, ['THUNDER', 'STORM'], art, { x: w * .78, y: h * .47, width: w * .38, height: h }, p);
    } else if (id === 'frost') {
      // An icy frame closes around a still face while shards drift outward.
      c.strokeStyle = '#c8f5ff99'; c.lineWidth = 2;
      c.strokeRect(box.x, box.y, box.w, box.h);
      for (let i = 0; i < 16; i++) {
        const side = i % 2 ? 1 : -1, q = (i / 2 | 0) / 7;
        const xx = side < 0 ? w * .025 : w * .665, yy = h * (.15 + q * .70);
        const reach = w * (.017 + (i % 3) * .007) * (.75 + p * .25);
        path(c, [[xx, yy - 10], [xx - side * reach, yy - 21], [xx - side * reach * .65, yy + 14], [xx, yy + 25]], '#d3f5ff22', '#c4f2ff99', 1);
      }
      for (let i = 0; i < 22; i++) {
        const xx = ((i * .137 + t * .018) % 1) * w, yy = ((i * .237 + t * .04) % 1) * h;
        star(c, xx, yy, h * (.004 + i % 3 * .002), 6, '#c7f4ff77', t * .3);
      }
      this.drawCinematicTitle(c, ['FROST', 'NOVA'], art, { x: w * .825, y: h * .45, width: w * .30, height: h }, p);
    } else if (id === 'meteor') {
      // A diagonal fist composition counters a falling field of meteors.
      path(c, [[w * .73, h * .055], [w, h * .055], [w, h * .945], [w * .61, h * .945]], '#180b10d9');
      path(c, [[w * .73, h * .055], [w * .61, h * .945]], null, '#ffa96b', 2);
      for (let i = 0; i < 12; i++) {
        const q = (i * .191 + t * .36) % 1, xx = w * ((i * .317) % .7), yy = h * (q * 1.25 - .12);
        c.strokeStyle = i % 2 ? '#ffbd6b77' : '#ffe4a133'; c.lineWidth = i % 3 ? 2 : 4;
        c.beginPath(); c.moveTo(xx - h * .08, yy - h * .22); c.lineTo(xx, yy); c.stroke();
        oval(c, xx, yy, 2, 3, '#ffdf9f99');
      }
      this.drawCinematicTitle(c, ['METEOR', 'FISTS'], art, { x: w * .81, y: h * .46, width: w * .34, height: h }, p);
    } else {
      // Titan holds the center while an enormous golden seal locks in place.
      const centerX = w * .5, centerY = h * .45, radius = Math.min(h * .44, w * .3) * (.91 + p * .09);
      const turn = t * .05;
      for (const scale of [1, .91]) {
        const points = Array.from({ length: 6 }, (_, i) => [centerX + Math.cos(i * TAU / 6 - Math.PI / 6 + turn) * radius * scale, centerY + Math.sin(i * TAU / 6 - Math.PI / 6 + turn) * radius * scale]);
        path(c, points, null, scale === 1 ? '#ffe5a499' : '#ffe5a455', scale === 1 ? 3 : 1);
      }
      for (let i = 0; i < 12; i++) {
        const a = i * TAU / 12, r1 = radius * 1.04, r2 = radius * 1.23;
        path(c, [[centerX + Math.cos(a) * r1, centerY + Math.sin(a) * r1], [centerX + Math.cos(a) * r2, centerY + Math.sin(a) * r2]], null, '#ffe3a755', 2);
      }
      const band = c.createLinearGradient(0, h * .65, 0, h * .94); band.addColorStop(0, '#100e0b00'); band.addColorStop(.35, '#100e0bdd'); band.addColorStop(1, '#100e0bef'); c.fillStyle = band; c.fillRect(0, h * .65, w, h * .30);
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      c.font = `800 ${Math.max(9, h * .023)}px system-ui, sans-serif`; c.fillStyle = '#ffedc6'; c.fillText(art.subtitle, centerX, h * .715);
      this.drawFittedText(c, art.name, centerX, h * .812, w * .76, h * .135, art.color, '#17110a');
      c.font = `800 ${Math.max(9, h * .022)}px system-ui, sans-serif`; c.fillStyle = '#e4c58c'; c.fillText(art.effect, centerX, h * .901);
    }

    const bar = h * .055;
    c.fillStyle = '#070b10'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    c.fillStyle = art.color; c.font = `800 ${Math.max(9, h * .021)}px system-ui, sans-serif`; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.fillText('P4P  /  GORILLA SMASH', w * .025, bar * .70);
    c.textAlign = 'right'; c.fillText(`${show?.personality || art.effect} · SHOW 1 / 3`, w * .975, h - bar * .34);
    // All motion derives from engine cinematicTime, including the exit fade;
    // portrait rotation, tab hiding and pause preserve precisely this frame.
    if (p > .94) { c.fillStyle = `rgba(5,9,14,${(p - .94) / .06 * .48})`; c.fillRect(0, 0, w, h); }
    c.restore();
  }

  cinematicMedia(id, variant) {
    const alternate = this.images['show_' + id];
    if (variant > 0 && alternate) {
      const height = (alternate.naturalHeight || alternate.height) / 2;
      return { image: alternate, source: { x: 0, y: (variant - 1) * height, w: alternate.naturalWidth || alternate.width, h: height } };
    }
    if (id === 'rage' && this.images.ragePortrait) {
      const image = this.images.ragePortrait, ux = image.naturalWidth / 1024, uy = image.naturalHeight / 1536;
      return { image, source: { x: 160 * ux, y: 30 * uy, w: 720 * ux, h: 1070 * uy } };
    }
    if (this.images.powerCinematics && POWER_ART[id]?.cell != null) {
      const image = this.images.powerCinematics, cell = POWER_ART[id].cell, width = image.naturalWidth / 2, height = image.naturalHeight / 2;
      return { image, source: { x: cell % 2 * width, y: Math.floor(cell / 2) * height, w: width, h: height } };
    }
    return null;
  }

  drawAlternatePowerShow(c, state, id, variant, show = {}) {
    const { width: w, height: h } = this.viewport, art = POWER_ART[id];
    const duration = Math.max(.1, state.cinematicDuration || 2.05);
    const p = clamp(1 - (state.cinematicTime || 0) / duration, 0, 1);
    const motion = this.reduceMotion ? 0 : 1;
    const anticipation = clamp(p / .27, 0, 1), release = clamp((p - .24) / .36, 0, 1);
    const ease = 1 - (1 - release) ** 3, time = p * duration * motion;
    const media = this.cinematicMedia(id, variant);
    const bgColors = { rage: ['#2d090b', '#5a1d16'], thunder: ['#061125', '#173f68'], frost: ['#061a28', '#244d5e'], meteor: ['#26090e', '#692314'], titan: ['#17130e', '#574721'] }[id];
    const frames = {
      rage: variant === 1 ? [.03, .13, .94, .64] : [.03, .09, .94, .69],
      thunder: variant === 1 ? [.02, .18, .96, .57] : [.08, .10, .84, .66],
      frost: variant === 1 ? [.06, .15, .88, .61] : [.025, .105, .95, .67],
      meteor: variant === 1 ? [.025, .18, .95, .58] : [.03, .08, .94, .69],
      titan: variant === 1 ? [.09, .15, .82, .61] : [.03, .115, .94, .65],
    };
    let [bx, by, bw, bh] = frames[id];
    const drift = motion * (1 - ease);
    if (id === 'thunder' && variant === 1) bx += drift * .07;
    if (id === 'meteor' && variant === 2) by -= drift * .06;
    if (id === 'titan' && variant === 2) { bx += drift * .03; bw -= drift * .06; }
    if (id === 'frost' && variant === 1) bx += motion * (p - .5) * .009;
    const box = { x: bx * w, y: by * h, w: bw * w, h: bh * h };
    c.save(); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    const bg = c.createRadialGradient(w * .5, h * .4, 4, w * .5, h * .4, Math.hypot(w, h) * .6);
    bg.addColorStop(0, bgColors[1]); bg.addColorStop(1, bgColors[0]); c.fillStyle = bg; c.fillRect(0, 0, w, h);
    if (media) {
      c.save(); c.globalAlpha = .20;
      this.drawImageProportional(c, media.image, media.source, { x: 0, y: h * .05, w, h: h * .90 }, 1, true); c.restore();
      // Each full panel is contained at one uniform scale. Motion moves the
      // frame, never stretches a face or crops the crown out of the main image.
      this.drawImageProportional(c, media.image, media.source, box, 1);
    } else {
      const scale = Math.min(box.w / 320, box.h / 265);
      c.save(); c.translate(box.x + box.w * .5, box.y + box.h * .94); c.scale(scale, scale);
      this.drawGorilla(c, { attackTimer: id === 'rage' || id === 'meteor' ? 1 : 0, mouthOpen: !['frost', 'titan'].includes(id) }, id === 'rage'); c.restore();
    }
    const edge = art.color;
    if (id === 'rage' && variant === 1) {
      // The Warlord squares up, then two chest beats send separate rings out.
      for (let beat = 0; beat < 2; beat++) {
        const q = this.reduceMotion ? .65 : clamp((p - .28 - beat * .22) / .24, 0, 1);
        if (q > 0 && q < 1) {
          c.save(); c.globalAlpha = (1 - q) * .75; c.strokeStyle = beat ? '#ffe7b3' : '#ff8a64'; c.lineWidth = Math.max(2, h * .008 * (1 - q));
          c.beginPath(); c.ellipse(w * (.47 + beat * .06), h * .53, w * (.06 + q * .29), h * (.07 + q * .24), 0, 0, TAU); c.stroke(); c.restore();
        }
      }
      const r = Math.min(h * .18, w * .13) * (.7 + ease * .3);
      crown(c, w * .5, h * .17, r, false);
      for (let i = 0; i < 12; i++) {
        const a = i * TAU / 12;
        path(c, [[w * .5 + Math.cos(a) * w * .41, h * .43 + Math.sin(a) * h * .36], [w * .5 + Math.cos(a) * w * .51, h * .43 + Math.sin(a) * h * .48]], null, '#ff977355', 2);
      }
    } else if (id === 'rage') {
      // Thronebreaker drives the frame down and opens angular floor faults.
      for (let i = 0; i < 9; i++) {
        const x = w * (.08 + i * .106), start = h * .74;
        c.beginPath(); c.moveTo(w * .5, start);
        c.lineTo(mix(w * .5, x, ease * .45), start - h * .035);
        c.lineTo(mix(w * .5, x, ease * .72), start + h * .035);
        c.lineTo(mix(w * .5, x, ease), start + h * (.06 + i % 3 * .017));
        c.strokeStyle = i % 2 ? '#ffe1a7bb' : '#ff6c4d88'; c.lineWidth = i % 3 ? 2 : 4; c.stroke();
      }
      if (release > 0) {
        c.strokeStyle = '#ffac7977'; c.lineWidth = 3;
        c.beginPath(); c.ellipse(w * .5, h * .74, w * (.05 + ease * .43), h * (.01 + ease * .07), 0, 0, TAU); c.stroke();
      }
      path(c, [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w * .94, box.y + box.h], [box.x + box.w * .03, box.y + box.h]], null, '#ffaf7d66', 1.5);
    } else if (id === 'thunder' && variant === 1) {
      // The Showoff flicks a horizontal bolt between three staggered cut lines.
      for (let lane = 0; lane < 3; lane++) {
        const q = this.reduceMotion ? 1 : clamp((p - .12 - lane * .12) / .22, 0, 1);
        const yy = h * (.25 + lane * .18);
        c.beginPath(); c.moveTo(w * .02, yy);
        for (let j = 1; j < 13; j++) c.lineTo(w * (.02 + q * j * .08), yy + Math.sin(j * 3.1 + lane + Math.floor(time * 9)) * h * .018);
        c.strokeStyle = lane === 1 ? '#deffffaa' : '#7bdeff55'; c.lineWidth = lane === 1 ? 3 : 1.5; c.stroke();
      }
      path(c, [[w * .17, h * .10], [w * .11, h * .77]], null, '#97eaff77', 2);
      path(c, [[w * .87, h * .10], [w * .79, h * .77]], null, '#97eaff77', 2);
    } else if (id === 'thunder') {
      // Heaven Splitter tears one huge vertical sky rift, then branches outward.
      const boltY = h * (.05 + ease * .72);
      c.beginPath(); c.moveTo(w * .53, h * .05); c.lineTo(w * .49, boltY * .38); c.lineTo(w * .56, boltY * .47); c.lineTo(w * .47, boltY * .72); c.lineTo(w * .52, boltY);
      c.strokeStyle = '#b6f5ff99'; c.lineWidth = Math.max(2, h * .009); c.stroke();
      c.strokeStyle = '#f0ffffbb'; c.lineWidth = 1.5; c.stroke();
      for (let side of [-1, 1]) for (let i = 0; i < 4; i++) {
        const yy = h * (.22 + i * .11), reach = w * (.09 + i * .035) * ease;
        path(c, [[w * .51, yy], [w * .51 + side * reach * .45, yy - 12], [w * .51 + side * reach * .65, yy + 9], [w * .51 + side * reach, yy - 4]], null, '#9ce9ff88', 2);
      }
      c.strokeStyle = '#a5efff88'; c.lineWidth = 2; c.strokeRect(box.x, box.y, box.w, box.h);
    } else if (id === 'frost' && variant === 1) {
      // The Ice Sage barely moves: an unblinking hold, then frost seals the lens.
      c.strokeStyle = '#d7f9ff99'; c.lineWidth = 1.3;
      c.strokeRect(box.x, box.y, box.w, box.h);
      for (let i = 0; i < 24; i++) {
        const q = i / 23, xx = box.x + box.w * q, size = h * (.024 + i % 4 * .008) * (.35 + ease * .65);
        for (const side of [-1, 1]) {
          const yy = side < 0 ? box.y : box.y + box.h;
          path(c, [[xx - size * .35, yy], [xx, yy - side * size], [xx + size * .35, yy]], '#d3f7ff22', '#c3efff88', 1);
        }
      }
      for (let i = 0; i < 12; i++) star(c, w * ((i * .137) % 1), h * ((i * .227 + time * .008) % .8), 2 + i % 3, 6, '#d3f7ff88', 0);
    } else if (id === 'frost') {
      // Absolute Zero summons a deliberate, rotating fan of crystal blades.
      const turn = motion * p * .08;
      for (let i = 0; i < 12; i++) {
        const a = i * TAU / 12 + turn, rx = w * (.30 + ease * .14), ry = h * (.19 + ease * .14);
        const xx = w * .5 + Math.cos(a) * rx, yy = h * .43 + Math.sin(a) * ry;
        c.save(); c.translate(xx, yy); c.rotate(a + Math.PI / 2);
        path(c, [[0, -h * .052], [h * .015, 0], [0, h * .045], [-h * .015, 0]], '#b7eeff33', '#e0fbffbb', 1.3); c.restore();
      }
      const radius = Math.min(w * .26, h * .31) * (.5 + ease * .5);
      c.strokeStyle = '#d9f9ff66'; c.lineWidth = 1.5; c.beginPath(); c.arc(w * .5, h * .43, radius, 0, TAU); c.stroke();
    } else if (id === 'meteor' && variant === 1) {
      // Wildfire shows off both burning hands before two sharp spark eruptions.
      for (const [side, start] of [[-1, .24], [1, .48]]) {
        const q = this.reduceMotion ? .65 : clamp((p - start) / .30, 0, 1);
        const xx = w * (.5 + side * .25), yy = h * .52;
        for (let i = 0; i < 10; i++) {
          const a = i * TAU / 10, radius = h * (.04 + q * .25);
          path(c, [[xx + Math.cos(a) * radius * .5, yy + Math.sin(a) * radius * .5], [xx + Math.cos(a) * radius, yy + Math.sin(a) * radius]], null, i % 2 ? '#ffc35e88' : '#ff704f66', 2);
        }
      }
      for (let i = 0; i < 12; i++) {
        const xx = w * ((i * .237 + time * .11) % 1), yy = h * (.13 + (i % 4) * .18);
        path(c, [[xx - w * .11, yy + h * .035], [xx, yy]], null, '#ffab5655', i % 3 ? 1 : 3);
      }
    } else if (id === 'meteor') {
      // Skyfall drops a comet into a single, spreading impact on the palace.
      const comet = this.reduceMotion ? .8 : ease;
      const xx = w * (.20 + comet * .37), yy = h * (.07 + comet * .60);
      c.strokeStyle = '#ff8b4e55'; c.lineWidth = h * .045; c.lineCap = 'round';
      c.beginPath(); c.moveTo(xx - w * .12, yy - h * .29); c.lineTo(xx, yy); c.stroke();
      c.strokeStyle = '#ffdb8cbb'; c.lineWidth = h * .010; c.stroke();
      star(c, xx, yy, h * .028, 6, '#fff0bcbb', time * .5);
      for (let i = 0; i < 3; i++) {
        const radius = w * (.10 + ease * .31 + i * .05);
        c.beginPath(); c.ellipse(w * .57, h * .74, radius, h * (.025 + ease * .07 + i * .01), 0, Math.PI, TAU); c.strokeStyle = i % 2 ? '#ff9e5f88' : '#ffdb8c99'; c.lineWidth = 2; c.stroke();
      }
    } else if (id === 'titan' && variant === 1) {
      // The Guardian locks four armor plates into a stable protective wall.
      for (const side of [-1, 1]) {
        const xx = w * (.5 + side * (.43 + drift * .10));
        path(c, [[xx, h * .15], [xx - side * w * .045, h * .19], [xx - side * w * .045, h * .70], [xx, h * .75]], '#ffda7933', '#ffe9a688', 2);
      }
      const inset = h * (.08 - ease * .045);
      for (const [xx, yy, sx, sy] of [[box.x, box.y, 1, 1], [box.x + box.w, box.y, -1, 1], [box.x, box.y + box.h, 1, -1], [box.x + box.w, box.y + box.h, -1, -1]]) {
        path(c, [[xx, yy + sy * inset], [xx, yy], [xx + sx * inset, yy]], null, '#ffe7a8bb', 3);
      }
    } else {
      // Golden Colossus pulls back to reveal the guardian and a vast royal seal.
      const radius = Math.min(w * .35, h * .36) * (.83 + ease * .17);
      for (const factor of [1, 1.14]) {
        const pts = Array.from({ length: 6 }, (_, i) => [w * .5 + Math.cos(i * TAU / 6 - Math.PI / 6) * radius * factor, h * .43 + Math.sin(i * TAU / 6 - Math.PI / 6) * radius * factor]);
        path(c, pts, null, factor === 1 ? '#ffe7a6bb' : '#d8b45a66', factor === 1 ? 2.5 : 1);
      }
      for (let i = 0; i < 14; i++) {
        const xx = w * ((i * .173) % 1), yy = h * (.78 - ((i * .127 + time * .05) % .70));
        path(c, [[xx, yy], [xx, yy - h * .07]], null, '#ffe8a366', i % 3 ? 1 : 2);
      }
    }

    // Short authored detail cuts establish a gesture before the wide reveal.
    // The full-image panel remains the stable view in reduced-motion mode.
    if (media && this.images['show_' + id] && !this.reduceMotion && p < .26) this.drawPowerDetailCut(c, media, id, variant, p, edge);

    // The title band never covers the character's face. Personality and show
    // identity are explicit, while all animation stays tied to cinematicTime.
    const shade = c.createLinearGradient(0, h * .73, 0, h * .95);
    shade.addColorStop(0, bgColors[0] + '00'); shade.addColorStop(.34, bgColors[0] + 'e8'); shade.addColorStop(1, bgColors[0] + 'f5');
    c.fillStyle = shade; c.fillRect(0, h * .73, w, h * .23);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `800 ${Math.max(9, h * .026)}px system-ui, sans-serif`; c.fillStyle = edge;
    c.fillText(`${art.name}  /  ${show.personality || ''}`, w * .5, h * .089, w * .90);
    const titleAlpha = this.reduceMotion ? 1 : .25 + anticipation * .75;
    c.save(); c.globalAlpha = titleAlpha;
    this.drawFittedText(c, show.name || art.name, w * .5, h * .825, w * .90, h * .105, edge, bgColors[0]);
    c.restore();
    c.font = `700 ${Math.max(9, h * .025)}px system-ui, sans-serif`; c.fillStyle = '#fff1d8';
    c.fillText(show.tagline || art.subtitle, w * .5, h * .901, w * .91);
    const bar = h * .05;
    c.fillStyle = '#08090d'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    c.fillStyle = edge; c.font = `800 ${Math.max(9, h * .020)}px system-ui, sans-serif`; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.fillText('P4P  /  GORILLA SMASH', w * .025, bar * .70);
    c.textAlign = 'right'; c.fillText(`SHOW ${variant + 1} / 3`, w * .975, h - bar * .32);
    if (p > .94) { c.fillStyle = `rgba(5,7,11,${(p - .94) / .06 * .48})`; c.fillRect(0, 0, w, h); }
    c.restore();
  }

  drawPowerDetailCut(c, media, id, variant, progress, color) {
    const { width: w, height: h } = this.viewport;
    // Source coordinates are normalized inside one illustrated show panel.
    // These cuts isolate an intentional gesture; the following wide shot
    // reveals the complete crown, figure and themed scenery without cropping.
    const shots = {
      rage: [
        { crop: [.14, .30, .46, .66], box: [.09, .18, .82, .49], drift: -.012 },
        { crop: [.56, .045, .23, .43], box: [.29, .14, .42, .55], drift: .010 },
      ],
      thunder: [
        { crop: [.43, .01, .20, .60], box: [.31, .14, .38, .55], drift: -.015 },
        { crop: [.39, .10, .25, .46], box: [.22, .16, .56, .51], drift: .010 },
      ],
      frost: [
        { crop: [.60, .25, .28, .25], box: [.075, .28, .85, .27], drift: .004 },
        { crop: [.065, .08, .27, .72], box: [.27, .13, .46, .56], drift: -.006 },
      ],
      meteor: [
        { crop: [.19, .35, .24, .60], second: [.59, .34, .23, .60], box: [.09, .17, .38, .51], drift: -.018 },
        { crop: [.10, .21, .34, .73], box: [.12, .15, .76, .54], drift: .018 },
      ],
      titan: [
        { crop: [.32, .43, .37, .44], box: [.16, .22, .68, .42], drift: 0 },
        { crop: [.28, .055, .14, .48], box: [.30, .14, .40, .55], drift: .007 },
      ],
    };
    const shot = shots[id]?.[variant - 1];
    if (!shot) return;
    const alpha = clamp((.26 - progress) / .065, 0, 1), advance = clamp(progress / .22, 0, 1);
    const crop = (values) => ({ x: media.source.x + values[0] * media.source.w, y: media.source.y + values[1] * media.source.h, w: values[2] * media.source.w, h: values[3] * media.source.h });
    const box = { x: (shot.box[0] + shot.drift * (1 - advance)) * w, y: shot.box[1] * h, w: shot.box[2] * w, h: shot.box[3] * h };
    c.save(); c.globalAlpha = alpha;
    c.fillStyle = '#05070cea'; c.fillRect(0, h * .105, w, h * .62);
    this.drawImageProportional(c, media.image, crop(shot.crop), box, 1, true);
    c.strokeStyle = color + 'cc'; c.lineWidth = Math.max(1.5, h * .004); c.strokeRect(box.x, box.y, box.w, box.h);
    if (shot.second) {
      const secondBox = { ...box, x: w * .53 - shot.drift * (1 - advance) * w };
      this.drawImageProportional(c, media.image, crop(shot.second), secondBox, 1, true);
      c.strokeRect(secondBox.x, secondBox.y, secondBox.w, secondBox.h);
    }
    c.fillStyle = color + '88';
    const line = Math.max(1, h * .003);
    c.fillRect(w * .04, h * .115, w * .20 * advance, line);
    c.fillRect(w * (.96 - .20 * advance), h * .71, w * .20 * advance, line);
    c.restore();
  }

  drawCinematicTitle(c, lines, art, box, p) {
    const arrival = this.reduceMotion ? 1 : clamp((p - .08) / .20, 0, 1);
    const x = box.x + (1 - arrival) * box.width * .06, h = box.height;
    c.save(); c.globalAlpha = .45 + arrival * .55; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.font = `800 ${Math.max(9, h * .023)}px system-ui, sans-serif`; c.fillStyle = art.color;
    c.fillText(art.subtitle, x, box.y - h * .115, box.width * .94);
    lines.forEach((line, i) => this.drawFittedText(c, line, x, box.y + h * .155 * i, box.width * .94, h * .16, art.color, '#07111c'));
    c.font = `800 ${Math.max(9, h * .025)}px system-ui, sans-serif`; c.fillStyle = '#fff0d2'; c.fillText(art.effect, x, box.y + h * .298, box.width * .93);
    c.restore();
  }

  drawFittedText(c, label, x, y, maxWidth, size, color, outline) {
    const family = 'Impact, "Arial Black", system-ui, sans-serif';
    c.font = `italic 1000 ${size}px ${family}`;
    const measured = c.measureText(label).width;
    if (measured > maxWidth) { size *= maxWidth / measured; c.font = `italic 1000 ${size}px ${family}`; }
    c.strokeStyle = outline; c.lineWidth = Math.max(3, size * .08); c.strokeText(label, x, y);
    c.fillStyle = color; c.fillText(label, x, y);
  }

  drawRing(c, r) {
    const p = 1 - r.life / r.maxLife;
    const radius = mix(r.radius, r.target, 1 - Math.pow(1 - p, 3));
    c.save(); c.translate(r.x, r.y); c.scale(1, r.upright ? 1 : .46); c.globalAlpha = Math.max(0, 1 - p);
    c.strokeStyle = r.color; c.lineWidth = ((1 - p) * 12 + 2) * Math.sqrt(FIGHTER_SCALE);
    c.shadowColor = r.color; c.shadowBlur = 15;
    c.beginPath(); c.arc(0, 0, radius, 0, TAU); c.stroke();
    c.restore();
  }

  drawStreaks(c, dt) {
    for (const s of this.streaks) {
      const p = 1 - s.life / s.maxLife;
      c.save(); c.translate(s.x, s.y); c.scale(s.facing * FIGHTER_SCALE, FIGHTER_SCALE);
      c.globalAlpha = (1 - p) * .8;
      c.strokeStyle = s.enemy ? '#ffb89b' : '#ffe9a5'; c.lineWidth = (s.heavy ? 12 : 7) * (1 - p) + 1;
      c.shadowColor = s.enemy ? '#ff684a' : '#ffb038'; c.shadowBlur = 14;
      c.beginPath(); c.ellipse(38, -5, 88 + p * 20, 42 + p * 5, -.1, -.7, 1.15); c.stroke();
      c.lineWidth = 2; c.globalAlpha *= .55;
      c.beginPath(); c.ellipse(45, -9, 94 + p * 24, 49, -.08, -.65, 1); c.stroke();
      c.restore(); s.life -= dt;
    }
    this.streaks = this.streaks.filter(s => s.life > 0);
  }

  drawParticles(c, dt) {
    for (const p of this.effects) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.gravity * dt; p.spin += dt * 4;
      c.save(); c.globalAlpha = clamp(p.life / p.maxLife * 1.5, 0, 1);
      if (p.star) star(c, p.x, p.y, p.size * 1.5, 4, p.color, p.spin);
      else { c.translate(p.x, p.y); c.rotate(p.spin); c.fillStyle = p.color; c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * .7); }
      c.restore();
    }
    this.effects = this.effects.filter(p => p.life > 0);
  }

  drawTexts(c, dt) {
    for (const t of this.texts) {
      const progress = 1 - t.life / t.maxLife;
      const pop = progress < .15 ? .8 + progress * 2.4 : 1.16 - Math.min(.16, progress * .2);
      c.save(); c.translate(t.x, t.y - progress * 45); c.rotate(t.tilt); c.scale(pop, pop);
      c.globalAlpha = Math.min(1, t.life / .2);
      c.font = `italic 1000 ${t.size}px Impact, "Arial Black", system-ui, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      c.strokeStyle = '#331914'; c.lineWidth = 6; c.strokeText(t.label, 0, 0);
      c.fillStyle = t.color; c.fillText(t.label, 0, 0);
      c.restore(); t.life -= dt;
    }
    this.texts = this.texts.filter(t => t.life > 0);
  }

  drawForeground(c) {
    const vignette = c.createRadialGradient(600, 355, 250, 600, 355, 720);
    vignette.addColorStop(0, 'rgba(12,6,9,0)'); vignette.addColorStop(.7, 'rgba(12,6,9,.03)'); vignette.addColorStop(1, 'rgba(9,5,9,.55)');
    c.fillStyle = vignette; c.fillRect(0, 0, W, H);
  }

  drawOffscreenIndicators(c, state) {
    if (state.mode !== 'playing' || this.viewport.width / this.viewport.scale >= 1150) return;
    const v = this.viewport;
    const left = -v.offsetX / v.scale, right = (v.width - v.offsetX) / v.scale;
    let leftCount = 0, rightCount = 0;
    for (const e of state.enemies || []) if (e.hp > 0) { if (e.x < left + 15) leftCount++; else if (e.x > right - 15) rightCount++; }
    for (const side of [-1, 1]) {
      const n = side === -1 ? leftCount : rightCount;
      if (!n) continue;
      const x = side === -1 ? 18 : v.width - 18, y = v.height * .53;
      c.save();
      roundBox(c, x - 14, y - 25, 28, 50, 13, '#2a111be0', '#f1b35777');
      path(c, side === -1 ? [[x + 3, y - 13], [x - 4, y - 8], [x + 3, y - 3]] : [[x - 3, y - 13], [x + 4, y - 8], [x - 3, y - 3]], null, '#ffcb77', 2);
      c.fillStyle = '#ffe2b0'; c.font = '800 12px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText(n, x, y + 15);
      c.restore();
    }
  }

  createPalace() {
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const c = canvas.getContext('2d');
    const wall = c.createLinearGradient(0, 0, 0, 400); wall.addColorStop(0, '#17101c'); wall.addColorStop(.6, '#3c2424'); wall.addColorStop(1, '#171016');
    c.fillStyle = wall; c.fillRect(0, 0, W, H);
    // Deep cathedral arches and softly lit gilded stone.
    for (const x of [160, 390, 810, 1040]) {
      c.beginPath(); c.moveTo(x - 72, 285); c.lineTo(x - 72, 125); c.quadraticCurveTo(x - 72, 30, x, 15); c.quadraticCurveTo(x + 72, 30, x + 72, 125); c.lineTo(x + 72, 285); c.closePath();
      c.fillStyle = '#0f0b13'; c.fill(); c.strokeStyle = '#7b532c'; c.lineWidth = 8; c.stroke();
      c.strokeStyle = '#b7803933'; c.lineWidth = 2; c.stroke();
      for (let yy = 100; yy < 280; yy += 45) { c.strokeStyle = '#342226'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 65, yy); c.lineTo(x + 65, yy); c.stroke(); }
    }
    for (const x of [42, 275, 925, 1158]) {
      const g = c.createLinearGradient(x - 28, 0, x + 28, 0); g.addColorStop(0, '#171014'); g.addColorStop(.35, '#483329'); g.addColorStop(.55, '#74604a'); g.addColorStop(.65, '#403027'); g.addColorStop(1, '#1c1418');
      roundBox(c, x - 27, 0, 54, 315, 4, g, '#8e673c');
      roundBox(c, x - 37, 25, 74, 13, 3, '#76552e', '#ba8e49');
      roundBox(c, x - 39, 285, 78, 21, 3, '#46332b', '#9f773a');
      c.strokeStyle = '#c2944e55'; c.beginPath(); c.moveTo(x - 10, 43); c.lineTo(x - 10, 281); c.stroke();
    }
    for (const x of [348, 852]) {
      path(c, [[x - 37, 0], [x + 37, 0], [x + 37, 165], [x, 195], [x - 37, 165]], '#671a29', '#c68d3c', 3);
      path(c, [[x - 25, 0], [x + 25, 0], [x + 25, 159], [x, 179], [x - 25, 159]], '#94283a');
      crown(c, x, 112, 44);
    }
    // Elevated royal throne.
    for (let i = 0; i < 4; i++) roundBox(c, 440 - i * 21, 248 + i * 16, 320 + i * 42, 20, 3, i % 2 ? '#4a3231' : '#674336', '#a8793f');
    c.save(); c.translate(600, 245);
    roundBox(c, -65, -157, 130, 159, 37, '#c79039', '#ffd681', 4);
    roundBox(c, -52, -143, 104, 138, 28, '#6b1830', '#e9b75e', 3);
    const seat = c.createLinearGradient(-40, 0, 50, 0); seat.addColorStop(0, '#8f2439'); seat.addColorStop(.5, '#bb3b50'); seat.addColorStop(1, '#69192c');
    roundBox(c, -69, -25, 138, 31, 10, seat, '#e4ad4f', 3);
    for (const x of [-78, 78]) { roundBox(c, x - 10, -59, 20, 89, 5, '#b7833b', '#ffe39c', 2); oval(c, x, -60, 18, 19, '#d6aa55'); }
    crown(c, 0, -157, 82, true);
    for (const y of [-105, -67]) for (const x of [-27, 0, 27]) oval(c, x, y, 3, 3, '#dfac59');
    c.restore();
    // Reflective perspective floor and crimson carpet.
    const floor = c.createLinearGradient(0, 302, 0, 700); floor.addColorStop(0, '#3a2928'); floor.addColorStop(.35, '#2b2228'); floor.addColorStop(1, '#17131c');
    c.fillStyle = floor; c.fillRect(0, 310, W, 390);
    c.lineWidth = 1;
    for (let i = -7; i <= 7; i++) { c.strokeStyle = '#aa804936'; c.beginPath(); c.moveTo(600 + i * 47, 310); c.lineTo(600 + i * 185, 700); c.stroke(); }
    for (const y of [336, 370, 416, 478, 560, 666]) { c.strokeStyle = '#bb8c4340'; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    path(c, [[502, 310], [698, 310], [846, 700], [354, 700]], '#772a3e', '#c2954b', 4);
    path(c, [[516, 310], [684, 310], [818, 700], [382, 700]], '#6b2337', '#d4a94f33', 2);
    c.save(); c.translate(600, 510); c.scale(1, .45); c.strokeStyle = '#d2a15744'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 90, 0, TAU); c.stroke(); crown(c, 0, 25, 83); c.restore();
    for (const x of [95, 1105]) {
      const g = c.createRadialGradient(x, 211, 0, x, 211, 170); g.addColorStop(0, '#ffb94d32'); g.addColorStop(1, '#ffb94d00'); c.fillStyle = g; c.fillRect(x - 170, 41, 340, 340);
      roundBox(c, x - 10, 240, 20, 75, 3, '#9c723b', '#e9bd6c', 2);
      path(c, [[x - 33, 226], [x + 33, 226], [x + 19, 247], [x - 19, 247]], '#ad7b37', '#e9bf72', 3);
      path(c, [[x - 23, 226], [x - 19, 197], [x - 11, 214], [x - 6, 179], [x + 1, 203], [x + 11, 188], [x + 14, 210], [x + 24, 199], [x + 20, 226]], '#fcad45');
      path(c, [[x - 13, 226], [x - 7, 208], [x, 216], [x + 7, 199], [x + 13, 226]], '#ffe59a');
    }
    // Subtle grain, baked once rather than rendered every frame.
    for (let i = 0; i < 7000; i++) { c.fillStyle = i % 2 ? '#ffd7a002' : '#00000006'; c.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5); }
    return canvas;
  }

  drawGorilla(c, f, raging) {
    // Hand-drawn fallback retains the crowned silhouette if an image cannot load.
    const attack = f.attackTimer > 0;
    path(c, [[-50, -151], [-72, -115], [-81, -20], [-20, -5], [58, -14], [51, -144]], '#a92843', '#501527', 3);
    path(c, [[-42, -143], [-63, -35], [-29, -18], [-13, -128]], '#d34756');
    if (f.spinKickActive) {
      const { cell } = this.spinKickPose(f), extended = cell === 2;
      const leg = (hipX, kneeX, kneeY, footX, footY) => {
        c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#211e27'; c.lineWidth = 38;
        c.beginPath(); c.moveTo(hipX, -40); c.lineTo(kneeX, kneeY); c.lineTo(footX, footY); c.stroke();
        c.strokeStyle = '#423a46'; c.lineWidth = 30; c.stroke();
        oval(c, kneeX, kneeY, 20, 18, '#b6882b'); oval(c, kneeX, kneeY - 2, 15, 11, '#e5bc57');
        oval(c, footX + 8, footY, 26, 14, '#504650', extended && footX > 0 ? -.35 : .18);
        for (let j = 0; j < 3; j++) oval(c, footX + 15 + j * 5, footY + 3, 4, 5, '#81717a');
      };
      leg(-18, -35, -29, -15, cell === 3 ? -1 : -24);
      leg(22, extended ? 65 : 41, extended ? -74 : -42, extended ? 116 : 28, extended ? -80 : cell === 3 ? -1 : -22);
    } else {
      oval(c, -22, -19, 28, 22, '#28252e', -.12); oval(c, 30, -18, 27, 21, '#29252f', .12);
      for (const x of [-27, 28]) { oval(c, x, -5, 29, 12, '#34313a'); for (let j = 0; j < 3; j++) oval(c, x + j * 9 - 10, 0, 4, 5, '#5a545b'); }
    }
    const torso = c.createLinearGradient(-60, -140, 60, -30); torso.addColorStop(0, '#5d5362'); torso.addColorStop(.45, '#34303b'); torso.addColorStop(1, '#1e1d26');
    oval(c, 0, -87, 59, 67, torso);
    oval(c, 9, -85, 39, 48, '#6a6067'); oval(c, 16, -91, 29, 35, '#837477');
    for (let side of [-1, 1]) {
      if (f.slamActive && f.slamPhase !== 'recovery') {
        const phase = f.slamPhase;
        const ground = phase === 'groundLeft' || phase === 'groundRight';
        const chest = phase === 'chestLeft' || phase === 'chestRight';
        const contactSide = phase === 'groundLeft' || phase === 'chestLeft' ? -1 : 1;
        const activeSide = side === contactSide;
        const fistX = phase === 'lift' ? side * 69 : ground ? side * 72 : chest && activeSide ? side * 8 : side * 81;
        const fistY = phase === 'lift' ? -217 : ground ? activeSide ? -9 : -195 : chest && activeSide ? -113 : -99;
        const elbowX = side * (ground ? 87 : chest ? 83 : 78), elbowY = (fistY - 112) / 2;
        c.strokeStyle = '#28232d'; c.lineWidth = 45; c.lineCap = 'round'; c.lineJoin = 'round';
        c.beginPath(); c.moveTo(side * 47, -112); c.lineTo(elbowX, elbowY); c.lineTo(fistX, fistY); c.stroke();
        c.strokeStyle = '#4e4350'; c.lineWidth = 34; c.stroke();
        oval(c, fistX, fistY, 27, 25, '#3f3541');
        roundBox(c, fistX - 25, fistY - 26, 50, 13, 4, '#d3a447', '#ffebb0', 2);
        for (let j = 0; j < 3; j++) oval(c, fistX - 12 + j * 12, fistY + 7, 6, 9, '#77636d');
        continue;
      }
      c.save(); c.translate(side * 47, -112); c.rotate(side === 1 && attack ? -1.1 : side * -.15);
      oval(c, 0, 20, 26, 43, torso); oval(c, 3, 58, 28, 29, '#37313d');
      roundBox(c, -24, 42, 50, 16, 5, '#d7a744', '#fff09c', 2);
      for (let j = 0; j < 3; j++) oval(c, -12 + j * 12, 69, 5.5, 9, '#655962');
      c.restore();
    }
    for (let i = 0; i < 13; i++) {
      const x = -48 + i * 8;
      path(c, [[x - 7, -141], [x - 3, -158 - Math.sin(i) * 5], [x + 3, -146], [x + 8, -154], [x + 9, -139]], '#e8d7ba');
    }
    oval(c, 3, -159, 41, 40, '#3a333e'); oval(c, 12, -151, 30, 25, '#777078');
    oval(c, -29, -162, 10, 13, '#4f4752'); oval(c, 37, -160, 8, 12, '#4f4752');
    path(c, [[-18, -174], [4, -170], [8, -163], [-19, -166]], '#221e26'); path(c, [[12, -170], [33, -178], [34, -168], [13, -163]], '#221e26');
    oval(c, -4, -164, 4, 3, raging ? '#fff38a' : '#ecb75e'); oval(c, 25, -166, 4, 3, raging ? '#fff38a' : '#ecb75e');
    oval(c, 14, -151, 13, 8, '#29242d'); oval(c, 9, -151, 2, 2, '#09080c'); oval(c, 20, -151, 2, 2, '#09080c');
    if (f.mouthOpen ?? this.mouthOpen({ ...f, isHero: true })) { oval(c, 11, -135, 17, 15, '#241019'); path(c, [[-2, -146], [4, -134], [8, -146], [18, -146], [22, -134], [27, -146]], '#ffedce'); }
    else { c.strokeStyle = '#2b202b'; c.lineWidth = 3; c.beginPath(); c.moveTo(-4, -134); c.quadraticCurveTo(11, -140, 26, -134); c.stroke(); }
    crown(c, 0, -190, 76, raging);
    c.strokeStyle = '#dfb254'; c.lineWidth = 5; c.beginPath(); c.arc(0, -144, 43, .2, Math.PI - .2); c.stroke();
    oval(c, 0, -100, 12, 12, '#b98028'); oval(c, 0, -100, 8, 8, '#f3d476');
    roundBox(c, -40, -38, 81, 15, 5, '#b47b30', '#ffe28e', 2); crown(c, 5, -26, 26);
  }

  drawAnimal(c, f) {
    const type = f.type, boss = type === 'boss', boar = type === 'boar' || boss, wolf = type === 'wolf', cat = type === 'cat';
    const scale = boss ? 1.55 : 1;
    c.scale(scale, scale);
    const fur = cat ? '#484253' : wolf ? '#91a3ad' : boar ? '#9b654e' : '#c48a4f';
    const light = cat ? '#777084' : wolf ? '#d6dddc' : boar ? '#c28a63' : '#e4b670';
    const dark = cat ? '#252132' : wolf ? '#56606e' : boar ? '#573a38' : '#775039';
    const kicking = f.attackKind === 'kick' && f.attackTimer > 0;
    const openMouth = f.mouthOpen ?? this.mouthOpen(f);
    // Visible tails, paws, ears and snouts keep every silhouette animalistic.
    c.strokeStyle = fur; c.lineWidth = cat ? 14 : 21; c.lineCap = 'round'; c.beginPath(); c.moveTo(-24, -47); c.quadraticCurveTo(-83, -64, -61, -100); c.stroke();
    c.strokeStyle = light; c.lineWidth = cat ? 5 : 7; c.beginPath(); c.moveTo(-62, -95); c.quadraticCurveTo(-70, -84, -63, -76); c.stroke();
    oval(c, -21, -9, 22, 13, dark);
    if (kicking) {
      c.lineCap = 'round'; c.strokeStyle = dark; c.lineWidth = 26;
      c.beginPath(); c.moveTo(9, -39); c.lineTo(39, -57); c.lineTo(77, -62); c.stroke();
      c.strokeStyle = fur; c.lineWidth = 21; c.stroke();
      oval(c, 83, -62, 22, 13, light, -.16);
      roundBox(c, 60, -76, 15, 25, 4, '#55402f', '#cda14e', 2);
    } else oval(c, 23, -8, 23, 13, dark);
    oval(c, 0, -55, boar ? 42 : 33, 48, fur);
    path(c, [[-28, -82], [-40, -74], [-29, -70], [-43, -60], [-31, -56], [-40, -42], [-25, -48], [-26, -27], [-11, -40]], fur);
    oval(c, 10, -56, 22, 34, light);
    roundBox(c, -34, -60, 69, 18, 4, boar ? '#382a32' : cat ? '#8b233a' : '#593844', '#c28b4a', 2);
    for (let side of [-1, 1]) {
      c.save(); c.translate(side * 31, -70); c.rotate(side * -.25 + (f.attackTimer > 0 && side === 1 ? (kicking ? -.3 : -.9) : 0));
      oval(c, 0, 18, 14, 28, fur); oval(c, 3, 39, 17, 13, light);
      if (boar) { roundBox(c, -16, 24, 34, 13, 4, '#3b3038', '#c89854', 2); path(c, [[-11, 24], [-8, 16], [-4, 24], [5, 24], [10, 14], [13, 24]], '#e1d4b7'); }
      else for (let j = 0; j < 3; j++) path(c, [[-7 + j * 8, 44], [-3 + j * 8, 51], [0 + j * 8, 43]], '#ecdfc8');
      c.restore();
    }
    const ears = boar ? [[-25, -111], [-35, -139], [-4, -122]] : [[-27, -119], [-27, -153], [-3, -132]];
    path(c, ears, dark); path(c, ears.map(([x, y]) => [x + 46, y + 1]), dark);
    oval(c, 4, -112, boar ? 40 : 34, 32, fur);
    path(c, [[-27, -116], [-40, -109], [-31, -102], [-43, -94], [-27, -91], [-34, -83], [-14, -88]], light);
    if (wolf) path(c, [[-17, -89], [-5, -72], [0, -84], [12, -71], [18, -88]], light);
    if (type === 'hyena' || boar) path(c, [[-20, -135], [-22, -156], [-12, -148], [-5, -163], [0, -147], [10, -159], [14, -139]], boar ? '#b8323e' : '#c83e3f');
    if (cat) {
      path(c, [[-28, -134], [-18, -148], [27, -138], [37, -117], [20, -111], [-28, -119]], '#322331', '#c78e40', 2);
      roundBox(c, -27, -103, 58, 15, 3, '#b72d46');
      path(c, [[-24, -97], [-54, -110], [-50, -86], [-20, -90]], '#b72d46');
    }
    // Long wolf/hyena muzzle; the boar gets an unmistakable pink snout and tusks.
    oval(c, 29, -104, boar ? 27 : cat ? 18 : 26, boar ? 20 : 15, light);
    if (boar) { oval(c, 43, -106, 20, 15, '#ce8b84'); oval(c, 39, -107, 3.5, 5, '#6d4349'); oval(c, 49, -107, 3.5, 5, '#6d4349'); }
    else { oval(c, 46, -109, cat ? 5 : 8, 5, '#27232e'); }
    path(c, [[-13, -125], [7, -120], [5, -113], [-13, -117]], dark); path(c, [[16, -120], [34, -125], [34, -117], [18, -113]], dark);
    oval(c, 0, -116, 4, 3.5, '#ffdb68'); oval(c, 25, -117, 4, 3.5, '#ffdb68');
    oval(c, 1, -116, 1.5, 3, '#2d2025'); oval(c, 26, -117, 1.5, 3, '#2d2025');
    if (openMouth) oval(c, 35, -94, boar ? 14 : 13, 9, '#241019');
    c.strokeStyle = '#432d36'; c.lineWidth = 2; c.beginPath(); c.moveTo(20, -94); c.quadraticCurveTo(36, openMouth ? -88 : -93, 48, -97); c.stroke();
    if (boar) { path(c, [[17, -91], [19, -113], [26, -100], [30, -93]], '#f7e3b9'); path(c, [[46, -93], [58, -113], [56, -91]], '#f7e3b9'); }
    else if (openMouth) { path(c, [[24, -94], [28, -87], [32, -94], [36, -93], [40, -86], [43, -95]], '#fff0cc'); }
    if (type === 'hyena') for (const [x, y] of [[-20, -66], [-25, -47], [16, -36], [-9, -32], [-16, -110]]) oval(c, x, y, 4, 5, dark, .3);
    if (cat) { c.strokeStyle = '#d1c8ba'; c.lineWidth = 1; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(34, -99); c.lineTo(62, -106 + i * 7); c.stroke(); } }
  }
}
