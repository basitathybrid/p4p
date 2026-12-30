// The gorilla jumps out of the banner, fills the screen, hits the glass twice and goes back.
// Everything is drawn on one see-through canvas over the page, so it is the same on every device.
// Places are in the video's own measure (VW wide); times are seconds of the video, which starts 1 second in.
const VW = 480, VH = 853.3, STRIP = [251, 454]
const COME = [0, .16], OUT = [.2, .5], HITS = [1.6, 2.27], BACK = [2.98, 3.42], LEAVE = [3.5, 3.85], FALL = 3.3, END = 4.35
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
    if (m[0] < -W * .2 || m[0] > W * 1.2 || m[1] < -H * .2 || m[1] > H * 1.2) continue
    pieces.push({ p, m, ring: k, vx: (m[0] - cx) / far * 900 * (.4 + r()), vy: -120 - r() * 320, spin: (r() - .5) * 7, late: r() * .16, tone: r() })
  }
  const lines = []
  for (let i = 0; i < rays; i++) lines.push({ p: at.map((ring) => ring[i]), w: 1 + r() * 1.6, end: 3 + Math.floor(r() * 6) })
  for (let k = 1; k < rings.length - 1; k++) for (let i = 0; i < rays; i++) if (r() < (k < 4 ? .85 : .45)) lines.push({ p: [at[k][i], at[k][(i + 1) % rays]], w: .6 + r() * 1.1, ring: k })
  return { cx, cy, pieces, lines }
}

function crackPicture(W, H, D, webs, reach) {
  const c = document.createElement('canvas'); c.width = W * D; c.height = H * D
  const x = c.getContext('2d'); x.scale(D, D); x.lineJoin = 'round'; x.lineCap = 'round'
  for (const { cx, cy, lines, pieces } of webs) {
    for (const piece of pieces) if (piece.ring < reach) { // glass that caught the light
      x.beginPath(); piece.p.forEach((q, i) => (i ? x.lineTo(...q) : x.moveTo(...q))); x.closePath()
      x.fillStyle = piece.tone > .6 ? `rgba(255,255,255,${(piece.tone - .6) * (piece.ring < 2 ? .75 : .28)})` : `rgba(0,0,0,${(.6 - piece.tone) * .22})`; x.fill()
    }
    for (const [color, wide, off] of [['rgba(0,0,0,.55)', 3, 1], ['rgba(190,215,255,.28)', 3, 0], ['rgba(255,255,255,.9)', .8, 0]]) for (const line of lines) {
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
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, W * .09); g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(.35, 'rgba(255,255,255,.2)'); g.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = g; x.fillRect(cx - W * .1, cy - W * .1, W * .2, W * .2)
  }
  return c
}

export function gorilla({ canvas, video, banner, W, H, D = 2, sound, onEnd }) {
  canvas.width = Math.round(W * D); canvas.height = Math.round(H * D)
  const x = canvas.getContext('2d'); x.imageSmoothingQuality = 'medium' // 'high' costs a phone half its frames
  // Full size: the whole screen is covered. Wide screens show him as tall as possible, with dark sides.
  const wide = W / H > 1
  const full = wide ? Math.min(W / VW, H / 560) : Math.max(W / VW, H / VH) * 1.03
  const faceY = wide ? 330 : W / H > .65 ? 325 : 395
  const small = banner.w / VW > banner.h / 203 * 1.15 ? banner.h / 203 * 1.0 : banner.w / VW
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
  let last = 0, running = true, hit = 0, ended = 0, seen = -1, moved = 0

  function burst(i) {
    for (let k = 0; k < 70; k++) {
      const a = r() * Math.PI * 2, v = (180 + r() * 900) * unit
      sparks.push({ x: hits[k % 2][0], y: hits[k % 2][1], vx: Math.cos(a) * v, vy: Math.sin(a) * v - 180, life: .35 + r() * .75, age: 0, s: (.5 + r() * 1.5) * unit, glass: k % 3 === 0 })
    }
    sound?.hit(i)
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(i ? [160, 40, 90] : [120, 30, 60])
  }

  function draw(t, dt) {
    const out = ease((t - OUT[0]) / (OUT[1] - OUT[0])), back = ease((t - BACK[0]) / (BACK[1] - BACK[0])), size = out * (1 - back)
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
    if (t < LEAVE[1]) {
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
      for (const e of embers) { const y = H - ((e.y + e.v * (t + 5) * 1.6) % (H + 20)), ex = e.x + Math.sin(t * 2 + e.p) * 14; x.fillStyle = `rgba(255,${130 + e.p * 10 | 0},40,${size * (.35 + .35 * Math.sin(t * 9 + e.p))})`; x.beginPath(); x.arc(ex, y, e.s * unit, 0, 7); x.fill() }
      // In the banner he comes up out of the picture on show there, and melts back into it.
      const hidden = 1 - ease((t - COME[0]) / (COME[1] - COME[0])) * (1 - ease((t - LEAVE[0]) / (LEAVE[1] - LEAVE[0])))
      if (hidden > 0) { x.globalCompositeOperation = 'destination-out'; x.fillStyle = `rgba(0,0,0,${hidden})`; x.fillRect(w.x, w.y, w.w, w.h) }
      x.globalCompositeOperation = 'source-over'
      x.restore()
    }
    // The cracked glass stays on the screen, then falls down.
    const fall = t - FALL
    if (since[0] >= 0 && fall < 0) { const p = pictures[since[1] >= 0 ? 1 : 0]; x.save(); x.translate(W / 2 + sx * .35, H / 2 + sy * .35); x.scale(1 + punch * .15, 1 + punch * .15); x.drawImage(p, -W / 2, -H / 2, W, H); x.restore() }
    if (fall >= 0) for (const { pieces } of [webs[1]]) for (const piece of pieces) {
      const f = Math.max(0, fall - piece.late), fade = 1 - ease((f - .55) / .35); if (fade <= 0) continue
      const px = piece.m[0] + piece.vx * f * .5, py = piece.m[1] + (piece.vy * f + 1900 * f * f) * unit
      if (py > H + 200) continue
      x.save(); x.translate(px, py); x.rotate(piece.spin * f); x.scale(1 - f * .15, Math.cos(piece.spin * f * .8) * .9 + .1)
      x.beginPath(); piece.p.forEach((q, i) => (i ? x.lineTo(q[0] - piece.m[0], q[1] - piece.m[1]) : x.moveTo(q[0] - piece.m[0], q[1] - piece.m[1]))); x.closePath()
      x.fillStyle = `rgba(${piece.tone > .5 ? '225,232,255' : '120,90,190'},${(.1 + piece.tone * .22) * fade})`; x.fill(); x.strokeStyle = `rgba(255,255,255,${.75 * fade})`; x.lineWidth = 1.1 * unit; x.stroke(); x.restore()
    }
    // Sparks and splinters.
    x.lineCap = 'round'; x.globalCompositeOperation = 'lighter'
    for (const s of sparks) {
      s.age += dt; if (s.age > s.life) continue
      s.vy += 1100 * dt * unit; s.vx *= 1 - dt * 1.4; s.x += s.vx * dt; s.y += s.vy * dt
      const a = 1 - s.age / s.life; x.strokeStyle = s.glass ? `rgba(235,242,255,${a})` : `rgba(255,${190 * a + 50 | 0},60,${a})`; x.lineWidth = s.s; x.beginPath(); x.moveTo(s.x, s.y); x.lineTo(s.x - s.vx * .03, s.y - s.vy * .03); x.stroke()
      if (!s.glass) { x.strokeStyle = `rgba(255,110,20,${a * .28})`; x.lineWidth = s.s * 4; x.stroke() }
    }
    x.globalCompositeOperation = 'source-over'
    // One white flash per hit.
    const flash = since.reduce((m, s) => Math.max(m, s >= 0 ? .75 * Math.exp(-s * 26) : 0), 0)
    if (flash > .02) { x.fillStyle = `rgba(255,244,225,${flash})`; x.fillRect(0, 0, W, H) }
  }

  function clock(now) {
    if (video.ended) { ended ||= now; return video.duration + (now - ended) / 1000 }
    return video.currentTime
  }
  function step(now) {
    if (!running) return
    const t = clock(now), dt = Math.min(.05, last ? (now - last) / 1000 : .016); last = now
    if (t !== seen) { seen = t; moved = now } else if (now - moved > STUCK_MS) return stop()
    while (hit < 2 && t >= HITS[hit]) burst(hit++)
    draw(t, dt)
    if (t >= END) return stop()
    requestAnimationFrame(step)
  }
  function stop() { if (!running) return; running = false; video.pause(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, canvas.width, canvas.height); onEnd?.() }
  // The glass is ready on the graphics chip before he starts, so nothing stops when he hits it.
  x.globalAlpha = .01; for (const p of pictures) x.drawImage(p, 0, 0, 8, 8)
  x.globalAlpha = 1; x.clearRect(0, 0, canvas.width, canvas.height)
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
