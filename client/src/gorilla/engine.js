// The gorilla jumps out of the room's logo, fills the screen and hits the glass twice. Then the glass breaks,
// his picture falls down with it, and the page behind is there. When the app is opened he comes out of the banner
// on Home instead (`goesBack`), and leaps back into it while the glass falls.
// Everything is drawn on one see-through canvas over the page, so it is the same on every device.
// Places are in the video's own measure (VW wide); times are seconds of the video, which starts 1 second in.
const VW = 480, VH = 853.3, STRIP = [251, 454]
const COME = [0, .14], OUT = [.16, .5], HITS = [1.6, 2.27], BREAK = 2.8, FALL_SECONDS = 1.3
const AWAY = 2.9, BACK = [2.95, 3.4], LEAVE = [3.4, 3.75], FALL = 3.05, END = 4.2 // when he goes back
const HOLD_MS = 6000 // for the page behind him to be ready; the glass stays whole meanwhile
const STUCK_MS = 1500 // a video that stands still never keeps the player waiting
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = (v) => { v = clamp(v); return v * v * (3 - 2 * v) }
const mix = (a, b, k) => a + (b - a) * k
function seeded(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 } }

// A web of cracks around the place that was hit, and the pieces of glass between them.
function web(W, H, cx, cy, seed) {
  const r = seeded(seed), rays = 21, far = Math.hypot(W, H)
  const rings = [0, .035, .085, .16, .27, .42, .62, 1.05]
  const angles = Array.from({ length: rays }, (_, i) => (i + (r() - .5) * .75) / rays * Math.PI * 2)
  const at = rings.map((ring, k) => angles.map((a) => {
    const d = ring * far * (k ? 1 + (r() - .5) * .45 : 0), b = a + (k ? (r() - .5) * .16 : 0)
    return [cx + Math.cos(b) * d, cy + Math.sin(b) * d]
  }))
  const pieces = []
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < rays; i++) {
    const j = (i + 1) % rays, p = k ? [at[k][i], at[k][j], at[k + 1][j], at[k + 1][i]] : [at[0][i], at[1][j], at[1][i]]
    const m = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0])
    if (m[0] < -W * .7 || m[0] > W * 1.7 || m[1] < -H * .7 || m[1] > H * 1.7) continue
    pieces.push({ p, m, ring: k, vx: (m[0] - cx) / far * 900 * (.4 + r()), vy: -120 - r() * 320, spin: (r() - .5) * 7, late: r() * .1 + k * .035, tone: r() })
  }
  const lines = []
  for (let i = 0; i < rays; i++) lines.push({ p: at.map((ring) => ring[i]), w: 1 + r() * 1.6, end: 3 + Math.floor(r() * 6) })
  for (let k = 1; k < rings.length - 1; k++) for (let i = 0; i < rays; i++) if (r() < (k < 4 ? .85 : .45)) lines.push({ p: [at[k][i], at[k][(i + 1) % rays]], w: .6 + r() * 1.1, ring: k })
  return { cx, cy, pieces, lines }
}

// The mirror is gold metal, front and back (Damian, 2026-12-30): polished like his crown, in the crown's own colours,
// from dark amber over deep orange gold to a thin bright light. Every piece shows its own part of one plate.
// `gleam`: only its light, see-through where the metal is dark, so his face stays clear behind the cracks.
const PLATE = 384, CROWN = [[0, 58, 22, 3], [.2, 112, 50, 7], [.42, 176, 92, 20], [.62, 221, 137, 36], [.78, 247, 180, 66], [.9, 255, 217, 128], [1, 255, 246, 214]]
const plates = {}
function goldPlate(gleam = false) {
  if (plates[gleam]) return plates[gleam]
  const plate = plates[gleam] = document.createElement('canvas'); plate.width = plate.height = PLATE
  const x = plate.getContext('2d'), image = x.createImageData(PLATE, PLATE), turn = Math.PI * 2 / PLATE
  const shades = Array.from({ length: 256 }, (_, n) => { const v = n / 255, k = Math.max(1, CROWN.findIndex((c) => c[0] >= v)), [a, b] = [CROWN[k - 1], CROWN[k]], z = (v - a[0]) / (b[0] - a[0]); return [1, 2, 3].map((c) => mix(a[c], b[c], z)) })
  for (let row = 0, o = 0; row < PLATE; row++) for (let col = 0; col < PLATE; col++, o += 4) {
    // Soft waves bent by other waves: what polished metal mirrors of a dark room with a few lamps.
    const u = col * turn, w = row * turn, bend = Math.sin(w + 1.3 * Math.sin(u)) * .9 + Math.sin(2 * w - u) * .45
    const wave = .5 + .5 * Math.sin(2 * u + bend * 1.7), lamp = Math.max(0, Math.sin(u + w + bend * 1.2)) ** 14
    const v = clamp(.12 + wave ** 1.5 * .66 + lamp * .5), color = shades[Math.round((gleam ? Math.min(v, .76) : v) * 255)]
    image.data[o] = color[0]; image.data[o + 1] = color[1]; image.data[o + 2] = color[2]; image.data[o + 3] = gleam ? 255 * clamp((v - .4) / .6) ** 1.4 : 255
  }
  x.putImageData(image, 0, 0)
  return plate
}
// A cut edge like the rim of the crown: bright where it faces the light, dark amber where it does not.
function bevel(x, piece, ox, oy, unit, strong = 1) {
  const { p, m } = piece
  for (let n = 0; n < p.length; n++) {
    const a = p[n], b = p[(n + 1) % p.length], inner = [a, b].map((q) => { const d = Math.hypot(m[0] - q[0], m[1] - q[1]) || 1, k = Math.min(.2, 6 * unit / d); return [q[0] + (m[0] - q[0]) * k, q[1] + (m[1] - q[1]) * k] })
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let light = ((b[1] - a[1]) * -.5 + (b[0] - a[0]) * .86) / long
    if ((b[1] - a[1]) * (m[0] - a[0]) - (b[0] - a[0]) * (m[1] - a[1]) > 0) light = -light
    x.beginPath(); x.moveTo(a[0] + ox, a[1] + oy); x.lineTo(b[0] + ox, b[1] + oy); x.lineTo(inner[1][0] + ox, inner[1][1] + oy); x.lineTo(inner[0][0] + ox, inner[0][1] + oy); x.closePath()
    x.fillStyle = light > 0 ? `rgba(255,222,140,${strong * (.3 + .6 * light)})` : `rgba(66,25,3,${strong * (.35 - .5 * light)})`; x.fill()
  }
}
// Lays the plate over a piece of size `R` around `m`, `slid` along by the light.
const layPlate = (pattern, m, R, angle, slid) => pattern.setTransform(new DOMMatrix().translate(m[0], m[1]).rotate(angle).scale(R * 2.4 / PLATE).translate(slid * PLATE, 0))
const sizeOf = (piece) => (piece.R ||= Math.max(...piece.p.map((q) => Math.hypot(q[0] - piece.m[0], q[1] - piece.m[1]))))

function crackPicture(W, H, D, webs, reach) {
  const c = document.createElement('canvas'); c.width = W * D; c.height = H * D
  const x = c.getContext('2d'); x.scale(D, D); x.lineJoin = 'round'; x.lineCap = 'round'
  const metal = x.createPattern(goldPlate(true), 'repeat'), last = webs.at(-1)
  for (const { cx, cy, lines, pieces } of webs) {
    for (const piece of pieces) if (piece.ring < reach) { // gold that caught the light
      x.beginPath(); piece.p.forEach((q, i) => (i ? x.lineTo(...q) : x.moveTo(...q))); x.closePath()
      if (cx !== last.cx) continue
      layPlate(metal, piece.m, sizeOf(piece), 20 + piece.tone * 50, piece.tone)
x.globalAlpha = (webs.length > 1 ? .5 : .3) * (piece.tone > .6 ? 1 : .45); x.fillStyle = metal; x.fill(); x.globalAlpha = 1
      if (piece.ring > 1) bevel(x, piece, 0, 0, Math.max(.6, W / 1100), webs.length > 1 ? .5 : .25)
    }
    for (const [color, wide, off] of [['rgba(48,18,2,.8)', 3.4, 1], ['rgba(214,126,30,.85)', 2.4, 0], ['rgba(255,226,150,.95)', .8, 0]]) for (const line of lines) {
      if (line.ring >= reach) continue
      const points = line.ring === undefined ? line.p.slice(0, Math.min(line.p.length, line.end + (reach > 5 ? 3 : 0), reach + 1)) : line.p
      // Jagged, and thinner the further it runs.
      for (let k = 1; k < points.length; k++) {
        const [a, b] = [points[k - 1], points[k]], long = Math.hypot(b[0] - a[0], b[1] - a[1]), parts = Math.max(2, Math.round(long / 26)), bend = seeded(1 + Math.abs(Math.round(a[0] * 31 + b[1] * 17)))
        const far = line.ring === undefined ? k : line.ring + 1
        x.beginPath(); x.moveTo(a[0] + off, a[1] + off)
        for (let n = 1; n <= parts; n++) { const z = n / parts, j = n < parts ? (bend() - .5) * Math.min(7, long * .1) : 0; x.lineTo(mix(a[0], b[0], z) - (b[1] - a[1]) / long * j + off, mix(a[1], b[1], z) + (b[0] - a[0]) / long * j + off) }
        x.strokeStyle = color; x.lineWidth = line.w * wide * Math.max(.28, .85 - far * .1) * Math.max(.7, W / 800); x.stroke()
      }
    }
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, W * .09); g.addColorStop(0, 'rgba(255,238,176,.8)'); g.addColorStop(.35, 'rgba(251,219,137,.24)'); g.addColorStop(1, 'rgba(217,164,58,0)')
    x.fillStyle = g; x.fillRect(cx - W * .1, cy - W * .1, W * .2, W * .2)
  }
  return c
}

// `banner`: where he starts. `onCovered` is told once he hides the whole page, `isReady` is asked before the glass breaks.
export function gorilla({ canvas, video, banner, W, H, D = 2, sound, onCovered, onBreak, isReady = () => true, goesBack = false, onEnd }) {
  canvas.width = Math.round(W * D); canvas.height = Math.round(H * D)
  const x = canvas.getContext('2d'); x.imageSmoothingQuality = 'medium' // 'high' costs a phone half its frames
  // Full size: the whole screen is covered. Wide screens show him as tall as possible, with dark sides.
  const wide = W / H > 1
  const full = wide ? Math.min(W / VW, H / 560) : Math.max(W / VW, H / VH) * 1.03
  const faceY = wide ? 330 : W / H > .65 ? 325 : 395
  const [across, down] = [banner.w / VW, banner.h / 203]
  const small = goesBack && across > down * 1.15 ? down : Math.max(across, down)
  const bannerCam = { s: small, x: banner.x + banner.w / 2, y: banner.y + banner.h / 2, fx: VW / 2, fy: (STRIP[0] + STRIP[1]) / 2 }
  const fullCam = { s: full, x: W / 2, y: H / 2, fx: VW / 2, fy: wide ? faceY : clamp(faceY, H / 2 / full, VH - H / 2 / full) }
  const place = (vx, vy) => [fullCam.x + (vx - fullCam.fx) * full, fullCam.y + (vy - fullCam.fy) * full]
  const hits = [place(195, 563), place(292, 548)]
  const webs = [web(W, H, ...hits[0], 7), web(W, H, ...hits[1], 41)]
  const pictures = [crackPicture(W, H, Math.min(D, 1.5), [webs[0]], 5), crackPicture(W, H, Math.min(D, 1.5), webs, 9)]
  const r = seeded(99), unit = Math.max(W, H) / 844
  const sparks = [], embers = Array.from({ length: 34 }, () => ({ x: r() * W, y: r() * H, v: 30 + r() * 90, s: .7 + r() * 1.9, p: r() * 9 }))
  const [bw, bh] = [video.videoWidth || VW, video.videoHeight || Math.round(VH)]
  const buffer = document.createElement('canvas'); buffer.width = bw; buffer.height = bh; const bx = buffer.getContext('2d', { alpha: false })
  // On wide screens his picture melts into the dark at both sides.
  const soft = document.createElement('canvas'); soft.width = wide ? bw : 1; soft.height = wide ? bh : 1; const fx = soft.getContext('2d')
  const sides = fx.createLinearGradient(0, 0, bw, 0); for (const [at, a] of [[0, 0], [.2, 1], [.8, 1], [1, 0]]) sides.addColorStop(at, `rgba(0,0,0,${a})`)
  let last = 0, running = true, hit = 0, seen = -1, moved = 0, covered = false, held = 0, broken = 0, glass = null, left = 0, fell = false

  function burst(i) {
    if (sparks.length > 150) sparks.splice(0, 70)
    for (let k = 0; k < 70; k++) {
      const a = r() * Math.PI * 2, v = (180 + r() * 900) * unit
      sparks.push({ x: hits[k % 2][0], y: hits[k % 2][1], vx: Math.cos(a) * v, vy: Math.sin(a) * v - 180, life: .35 + r() * .75, age: 0, s: (.5 + r() * 1.5) * unit, glass: k % 3 === 0 })
    }
    sound?.hit(i)
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(i ? [160, 40, 90] : [120, 30, 60])
  }

  // The screen as it is now, seen in the gold mirror and painted on its pieces.
  function takeGlass() {
    const shot = document.createElement('canvas'); shot.width = canvas.width; shot.height = canvas.height
    const sx = shot.getContext('2d'); sx.drawImage(canvas, 0, 0)
    sx.globalCompositeOperation = 'color'; sx.globalAlpha = .85; sx.fillStyle = '#c97a1e'; sx.fillRect(0, 0, shot.width, shot.height)
    glass = x.createPattern(shot, 'no-repeat'); glass.setTransform(new DOMMatrix().scale(1 / D))
  }
  function shatter(now) {
    broken = now
    takeGlass()
    video.pause()
    burst(1)
    onBreak?.()
  }

  function sparkle(dt) {
    x.lineCap = 'round'; x.globalCompositeOperation = 'lighter'
    for (const s of sparks) {
      s.age += dt; if (s.age > s.life) continue
      s.vy += 1100 * dt * unit; s.vx *= 1 - dt * 1.4; s.x += s.vx * dt; s.y += s.vy * dt
      const a = 1 - s.age / s.life; x.strokeStyle = s.glass ? `rgba(255,226,150,${a})` : `rgba(255,${190 * a + 50 | 0},60,${a})`; x.lineWidth = s.s; x.beginPath(); x.moveTo(s.x, s.y); x.lineTo(s.x - s.vx * .03, s.y - s.vy * .03); x.stroke()
      if (!s.glass) { x.strokeStyle = `rgba(255,110,20,${a * .28})`; x.lineWidth = s.s * 4; x.stroke() }
    }
    x.globalCompositeOperation = 'source-over'
  }

  const metal = x.createPattern(goldPlate(), 'repeat')
  const turnOf = (piece, f) => Math.sign(piece.spin || 1) * (4.2 + Math.abs(piece.spin) * 1.5) * f
  // The light runs over the metal while the piece turns.
  const fillGold = (piece, turn, m = [0, 0]) => { layPlate(metal, m, sizeOf(piece), 20 + piece.tone * 50, piece.tone + turn * .16); x.fillStyle = metal; x.fill() }
  // A thin dark line round the piece, and its shining rim.
  const cut = (piece, ox = -piece.m[0], oy = -piece.m[1]) => { x.strokeStyle = 'rgba(66,25,3,.9)'; x.lineWidth = 1.3 * unit; x.stroke(); bevel(x, piece, ox, oy, unit) }
  const outline = (piece) => { x.beginPath(); piece.p.forEach((q, n) => (n ? x.lineTo(q[0] - piece.m[0], q[1] - piece.m[1]) : x.moveTo(q[0] - piece.m[0], q[1] - piece.m[1]))); x.closePath() }
  // Seen from the side a piece is a thin line, never nothing.
  const flat = (turn) => { const c = Math.cos(turn); return Math.abs(c) < .06 ? .06 * (Math.sign(c) || 1) : c }

  // The pieces fall towards the player and down; behind them is the page.
  function drawFall(fall, dt) {
    x.setTransform(D, 0, 0, D, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'
    x.clearRect(0, 0, W, H)
    const { cx, cy, pieces } = webs[1]
    for (let i = pieces.length - 1; i >= 0; i--) {
      const piece = pieces[i], f = Math.max(0, fall - piece.late), fade = 1 - ease((f - .7) / .3)
      if (fade <= 0) continue
      const push = f * .35, px = piece.m[0] + (piece.m[0] - cx) * push + piece.vx * f * .4, py = piece.m[1] + (piece.m[1] - cy) * push + (piece.vy * .7 * f + 1700 * f * f) * unit
      if (py > H * 1.7) continue
      const near = 1 + f * .22, turn = turnOf(piece, f), side = flat(turn)
      x.save(); x.globalAlpha = fade; x.translate(px, py); x.rotate(piece.spin * f * .5); x.scale(near, near * side)
      if (side < 0) { outline(piece); fillGold(piece, turn); cut(piece); x.restore(); continue }
      x.translate(-piece.m[0], -piece.m[1])
      x.beginPath(); piece.p.forEach((q, n) => (n ? x.lineTo(...q) : x.moveTo(...q))); x.closePath()
      x.fillStyle = glass; x.fill()
      if (f > 0) { x.globalAlpha = fade * clamp(f * 5) * (.34 + piece.tone * .3); fillGold(piece, turn, piece.m); x.globalAlpha = fade }
      // Until a piece moves, its own colour closes the thin line to the next one.
      if (f > 0) cut(piece, 0, 0); else { x.strokeStyle = glass; x.lineWidth = 1.5; x.stroke() }
      x.restore()
    }
    sparkle(dt)
    const flash = .55 * Math.exp(-fall * 22)
    if (flash > .02) { x.fillStyle = `rgba(255,244,225,${flash})`; x.fillRect(0, 0, W, H) }
  }

  // The banner's picture is there again while the gold pieces fall over the page.
  function drawPieces(fall) {
    for (const piece of webs[1].pieces) {
      const f = Math.max(0, fall - piece.late), fade = 1 - ease((f - .55) / .35)
      if (fade <= 0) continue
      const px = piece.m[0] + piece.vx * f * .5, py = piece.m[1] + (piece.vy * f + 1900 * f * f) * unit
      if (py > H + 200) continue
      const turn = turnOf(piece, f), side = flat(turn)
      x.save(); x.globalAlpha = fade; x.translate(px, py); x.rotate(piece.spin * f * .6); x.scale(1 - f * .15, side * (1 - f * .15))
      outline(piece)
      // Still see-through where the mirror hangs together, so he is seen leaping back; solid metal once it is loose.
      x.globalAlpha = fade * (side < 0 ? 1 : .4 + .6 * clamp(f / .28)); fillGold(piece, turn)
      // The front keeps what the mirror showed, in gold.
      if (side > 0) { x.save(); x.translate(-piece.m[0], -piece.m[1]); x.globalAlpha = fade * .5 * clamp(f / .28); x.beginPath(); piece.p.forEach((q, n) => (n ? x.lineTo(...q) : x.moveTo(...q))); x.closePath(); x.fillStyle = glass; x.fill(); x.restore(); outline(piece) }
      x.globalAlpha = fade; cut(piece); x.restore()
    }
  }

  // `wait`: seconds the glass is holding; the embers go on, so it never looks stuck.
  function draw(t, dt, wait = 0) {
    const size = ease((t - OUT[0]) / (OUT[1] - OUT[0])) * (goesBack ? 1 - ease((t - BACK[0]) / (BACK[1] - BACK[0])) : 1)
    const fallen = goesBack && t >= FALL
    const since = HITS.map((h) => t - h)
    const roar = ease((t - .88) / .14) * (1 - ease((t - 1.36) / .14)), stare = ease((t - .5) / .25) * (1 - ease((t - .8) / .1))
    let kick = 0, punch = 0
    since.forEach((s, i) => { if (s >= 0) { kick += (i ? 1.25 : 1) * Math.exp(-s * 5.2); punch += (i ? .17 : .13) * Math.exp(-s * 7) } })
    const wind = ease((t - 1.42) / .12) * (since[0] < 0 ? 1 : 0) + ease((t - 2.05) / .16) * (since[1] < 0 ? 1 : 0)
    const zoom = 1 + size * (stare * .06 * clamp((t - .5) / .35) + roar * .07 + punch - wind * .04)
    const shake = size * (kick * 26 + roar * 7) * unit
    const sx = shake * Math.sin(t * 97) , sy = shake * Math.cos(t * 83) * .9, turn = size * (kick * .028 + roar * .006) * Math.sin(t * 71)

    x.setTransform(D, 0, 0, D, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'
    x.clearRect(0, 0, W, H)
    // The window he comes through grows from the banner to the whole screen.
    const w = { x: mix(banner.x, -4, size), y: mix(banner.y, -4, size), w: mix(banner.w, W + 8, size), h: mix(banner.h, H + 8, size) }
    if (!goesBack || t < LEAVE[1]) {
      bx.drawImage(video, 0, 0, bw, bh)
      if (wide) { fx.globalCompositeOperation = 'copy'; fx.drawImage(buffer, 0, 0); fx.globalCompositeOperation = 'destination-in'; fx.fillStyle = sides; fx.fillRect(0, 0, bw, bh) }
      const front = wide ? soft : buffer
      const cam = { s: Math.exp(mix(Math.log(bannerCam.s), Math.log(fullCam.s), size)), x: mix(bannerCam.x, fullCam.x, size), y: mix(bannerCam.y, fullCam.y, size), fy: mix(bannerCam.fy, fullCam.fy, size) }
      const paint = (scale, ox = 0, oy = 0) => {
        const s = cam.s * zoom * scale
        x.save(); x.translate(cam.x + sx + ox, cam.y + sy + oy); x.rotate(turn); x.drawImage(front, -VW / 2 * s, -cam.fy * s, VW * s, VH * s); x.restore()
      }
      x.save(); x.beginPath(); x.rect(w.x, w.y, w.w, w.h); x.clip()
      x.fillStyle = '#000'; x.fillRect(w.x, w.y, w.w, w.h)
      if (wide) { x.globalAlpha = mix(.55, .2, size); x.save(); x.translate(W / 2 + (banner.x + banner.w / 2 - W / 2) * (1 - size), cam.y); const s = Math.max(W, banner.w) / VW * 1.1; x.drawImage(buffer, -VW / 2 * s, -cam.fy * s, VW * s, VH * s); x.restore(); x.globalAlpha = 1 }
      paint(1)
      // Speed lines from the picture itself: the roar and the hits pull it towards the player.
      const pull = clamp(roar * .55 + kick * .8) * size
      if (pull > .03) { x.imageSmoothingQuality = 'low'; for (let k = 1; k <= 5; k++) { x.globalAlpha = pull * .2 / k ** .4; paint(1 + k * .028 * (1 + kick)) } x.globalAlpha = 1; x.imageSmoothingQuality = 'medium' }
      // Red and blue slip apart for a moment.
      if (kick * size > .12) { x.globalCompositeOperation = 'lighter'; x.globalAlpha = Math.min(.32, kick * .3); paint(1.012, 9 * kick * unit, 0); paint(1.012, -9 * kick * unit, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1 }
      // His eyes burn while he stares.
      if (stare > .02) {
        x.globalCompositeOperation = 'lighter'
        for (const eye of [[184, 353], [293, 353]]) {
          const s = cam.s * zoom, ex = cam.x + (eye[0] - VW / 2) * s, ey = cam.y + (eye[1] - cam.fy) * s, R = 46 * s, g = x.createRadialGradient(ex, ey, 0, ex, ey, R)
          const a = stare * (.75 + .25 * Math.sin(t * 40)); g.addColorStop(0, `rgba(255,120,30,${.8 * a})`); g.addColorStop(.25, `rgba(255,40,0,${.4 * a})`); g.addColorStop(1, 'rgba(255,0,0,0)'); x.fillStyle = g; x.fillRect(ex - R, ey - R, R * 2, R * 2)
        }
        x.globalCompositeOperation = 'source-over'
      }
      // Dark corners, red while he roars.
      const v = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.hypot(W, H) * .56)
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(${Math.round(150 * roar + 90 * clamp(kick))},0,0,${(.35 + .4 * Math.max(roar, clamp(kick))) * size})`); x.fillStyle = v; x.fillRect(w.x, w.y, w.w, w.h)
      // Embers rise around him.
      x.globalCompositeOperation = 'lighter'
      for (const e of embers) { const y = H - ((e.y + e.v * (t + wait + 5) * 1.6) % (H + 20)), ex = e.x + Math.sin(t * 2 + e.p) * 14; x.fillStyle = `rgba(255,${130 + e.p * 10 | 0},40,${size * (.35 + .35 * Math.sin(t * 9 + e.p))})`; x.beginPath(); x.arc(ex, y, e.s * unit, 0, 7); x.fill() }
      // He comes up out of the logo or the banner, and melts back into the banner.
      const hidden = 1 - ease((t - COME[0]) / (COME[1] - COME[0])) * (goesBack ? 1 - ease((t - LEAVE[0]) / (LEAVE[1] - LEAVE[0])) : 1)
      if (hidden > 0) { x.globalCompositeOperation = 'destination-out'; x.fillStyle = `rgba(0,0,0,${hidden})`; x.fillRect(w.x, w.y, w.w, w.h) }
      x.globalCompositeOperation = 'source-over'
      x.restore()
    }
    // The cracked glass.
    if (fallen) drawPieces(t - FALL)
    else if (since[0] >= 0) { const p = pictures[since[1] >= 0 ? 1 : 0]; x.save(); x.translate(W / 2 + sx * .35, H / 2 + sy * .35); x.scale(1 + punch * .15, 1 + punch * .15); x.drawImage(p, -W / 2, -H / 2, W, H); x.restore() }
    sparkle(dt)
    // One white flash per hit.
    const flash = since.reduce((m, s) => Math.max(m, s >= 0 ? .75 * Math.exp(-s * 26) : 0), 0)
    if (flash > .02) { x.fillStyle = `rgba(255,244,225,${flash})`; x.fillRect(0, 0, W, H) }
  }

  function step(now) {
    if (!running) return
    const dt = Math.min(.05, last ? (now - last) / 1000 : .016); last = now
    if (broken) {
      const fall = (now - broken) / 1000
      drawFall(fall, dt)
      if (fall >= FALL_SECONDS) return stop()
      requestAnimationFrame(step)
      return
    }
    if (goesBack && !left && (video.ended || video.currentTime >= AWAY)) { left = now; takeGlass() }
    // The video is over before he is back; from then on the clock goes on by itself.
    const t = left ? AWAY + (now - left) / 1000 : goesBack ? video.currentTime : video.ended ? BREAK : Math.min(BREAK, video.currentTime)
    if (goesBack && t >= FALL && !fell) { fell = true; onBreak?.() }
    if (goesBack && t >= END) return stop()
    if (t !== seen) { seen = t; moved = now } else if ((goesBack || t < BREAK) && now - moved > STUCK_MS) return stop()
    if (!covered && t > OUT[1] + .04) { covered = true; onCovered?.() }
    while (hit < 2 && t >= HITS[hit]) burst(hit++)
    if (!goesBack && t >= BREAK && !held) { held = now; video.pause() }
    draw(t, dt, held ? (now - held) / 1000 : 0)
    if (held && (isReady() || now - held > HOLD_MS)) shatter(now)
    requestAnimationFrame(step)
  }
  function stop() { if (!running) return; running = false; video.pause(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, canvas.width, canvas.height); onEnd?.() }
  // The glass is ready on the graphics chip before he starts, so nothing stops when he hits it.
  x.globalAlpha = .01; for (const p of pictures) x.drawImage(p, 0, 0, 8, 8)
  // The first falling frame too: a graphics chip needs a moment for what it draws the first time.
  takeGlass(); drawFall(.05, 0)
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, canvas.width, canvas.height)
  return { start() { requestAnimationFrame(step) }, stop, draw, burst }
}

// A deep boom and breaking glass under the video's own howl.
export function hitSound(context, target) {
  const noise = context.createBuffer(1, context.sampleRate, context.sampleRate); const n = noise.getChannelData(0); for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1
  return { hit(i) {
    const now = context.currentTime, o = context.createOscillator(), g = context.createGain()
    o.frequency.setValueAtTime(i ? 105 : 90, now); o.frequency.exponentialRampToValueAtTime(28, now + .5); g.gain.setValueAtTime(1.1, now); g.gain.exponentialRampToValueAtTime(.001, now + .75); o.connect(g).connect(target); o.start(now); o.stop(now + .8)
    for (const [f, q, v, d] of [[3800, .7, .5, .35], [7200, 2, .4, .6], [420, .6, .7, .18]]) { const s = context.createBufferSource(), b = context.createBiquadFilter(), a = context.createGain(); s.buffer = noise; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; a.gain.setValueAtTime(v, now); a.gain.exponentialRampToValueAtTime(.001, now + d); s.connect(b).connect(a).connect(target); s.start(now); s.stop(now + d) }
  } }
}
