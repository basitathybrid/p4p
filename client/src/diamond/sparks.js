// Diamonds that fall past, and gold sparks at every hit, on one see-through canvas over the king and behind the words.
import { TIMES } from './times'

const SHARDS = 5
const SIZES = [.45, .62, .82, 1.1] // each stone is drawn at about the size it is seen: made much smaller, its thin edges break up
const rand = (a, b) => a + Math.random() * (b - a)

// A long cut stone, drawn once per kind: clear faces that each catch the light in their own way, a bright heart, thin
// shining edges and a soft light around it.
function shard(size, kind) {
  const canvas = document.createElement('canvas'), wide = size * [.42, .5, .36, .58, .46][kind], room = Math.ceil(size * .09) + 3
  canvas.width = Math.ceil(wide) + room * 2; canvas.height = Math.ceil(size) + room * 2
  const x = canvas.getContext('2d'), m = canvas.width / 2
  const at = (across, down) => [m + across * wide / 2, room + down * size]
  const a = [.27, .33, .23, .35, .3][kind], b = [.7, .64, .76, .67, .73][kind]
  const top = at(.16, 0), bottom = at(-.14, 1)
  const [l1, l2, r1, r2] = [at(-1, a), at(-.9, b), at(.92, a * .9), at(1, b * .96)]
  const [c1, c2, d1, d2] = [at(-.38, a * 1.2), at(-.3, b * .95), at(.42, a * 1.12), at(.46, b * 1.02)]
  const path = (points) => { x.beginPath(); points.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.closePath() }
  const blend = (from, to, colors) => { const light = x.createLinearGradient(...from, ...to); colors.forEach((color, i) => light.addColorStop(i / (colors.length - 1), color)); return light }
  const whole = [top, r1, r2, bottom, l2, l1]
  path(whole); x.shadowColor = 'rgba(176,96,255,.85)'; x.shadowBlur = size * .08; x.fillStyle = '#5a1fc4'; x.fill(); x.shadowBlur = 0; x.shadowColor = 'transparent'
  const faces = [
    [[top, l1, c1], ['#f6eeff', '#a878ff', '#d9c2ff']], [[top, c1, d1], ['#ffffff', '#d3bbff', '#8a52f2']], [[top, d1, r1], ['#c7a4ff', '#5b1fd0', '#8d55f5']],
    [[l1, l2, c2, c1], ['#7a3ee6', '#c4a0ff', '#5a22c8']], [[c1, c2, d2, d1], ['#efe4ff', '#9258f5', '#e9dcff']], [[d1, d2, r2, r1], ['#4a16b0', '#8f58f6', '#3c0f98']],
    [[l2, bottom, c2], ['#b48aff', '#4a18b4']], [[c2, bottom, d2], ['#7d43ee', '#f3eaff']], [[d2, bottom, r2], ['#3f119e', '#a77cff']],
  ]
  for (const [points, colors] of faces) { path(points); x.fillStyle = blend(points[0], points[Math.ceil(points.length / 2)], colors); x.fill() }
  // What shines through from the other side.
  x.save(); path(whole); x.clip(); x.globalCompositeOperation = 'lighter'
  for (const [points, color] of [[[c1, at(.1, .5), l2], 'rgba(120,200,255,.3)'], [[d1, at(-.1, .56), d2], 'rgba(255,170,240,.28)'], [[at(-.2, .4), at(.3, .36), at(.05, .7)], 'rgba(255,255,255,.3)']]) { path(points); x.fillStyle = color; x.fill() }
  const heart = at(0, .45), light = x.createRadialGradient(...heart, 0, ...heart, wide * .6)
  light.addColorStop(0, 'rgba(255,255,255,.6)'); light.addColorStop(.4, 'rgba(214,180,255,.22)'); light.addColorStop(1, 'rgba(160,90,255,0)')
  x.fillStyle = light; x.fillRect(0, 0, canvas.width, canvas.height); x.restore()
  x.lineJoin = 'round'; x.lineWidth = Math.max(.75, size / 150); x.strokeStyle = 'rgba(255,250,255,.7)'
  for (const [points] of faces) { path(points); x.stroke() }
  x.lineWidth = Math.max(1, size / 95); x.strokeStyle = blend(top, bottom, ['#ffffff', 'rgba(214,184,255,.75)', '#ffffff']); path(whole); x.stroke()
  return canvas
}

function glow() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128
  const x = canvas.getContext('2d'), light = x.createRadialGradient(64, 64, 0, 64, 64, 64)
  light.addColorStop(0, '#fffbe8'); light.addColorStop(.18, '#ffdc7a'); light.addColorStop(.5, 'rgba(240,140,16,.35)'); light.addColorStop(1, 'rgba(240,140,16,0)')
  x.fillStyle = light; x.fillRect(0, 0, 128, 128)
  return canvas
}

// `places()` gives the middle of his hands, of his head and of UNLOCKED on the screen. On a device
// that cannot keep up it does with less, and `onSlow` is told once. Returns what stops it.
export function runSparks(canvas, places, startedAt, onSlow) {
  const x = canvas.getContext('2d'), dot = glow()
  let [W, H, D] = [0, 0, 1]
  let slow = false, pace = 16, seen = 0
  let stones = [], kinds = [], sparks = [], frame = 0, last = performance.now(), hits = [[TIMES.catch, 'hands', 110], [TIMES.crowned, 'head', 70], [TIMES.diamond, 'words', 40], [TIMES.unlocked, 'words', 120], [TIMES.button, 'words', 50]]
  const stone = (y) => {
    // Past the king, not over his face: he is in the middle, and on the left on a phone on its side.
    const near = Math.random() ** 2, beside = W > H && H <= 560, side = Math.random() < .5 ? (beside ? rand(-.03, .07) : rand(-.03, .24)) : (beside ? rand(.47, 1.03) : rand(.76, 1.03))
    return { near, x: (beside || Math.random() < .95 ? side : rand(.2, .8)) * W, y, kind: Math.floor(rand(0, SHARDS)), size: .38 + near * .72, speed: (.09 + near * .26) * H, drift: rand(-.02, .02) * W, turn: rand(0, 6.3), spin: rand(-1.1, 1.1), roll: rand(0, 6.3), rollBy: rand(1.2, 3) }
  }
  const measure = () => {
    W = canvas.clientWidth; H = canvas.clientHeight
    const sharp = Math.min(window.devicePixelRatio || 1, 3)
    D = slow ? Math.max(1, sharp / 2) : Math.min(sharp, Math.max(1, Math.sqrt(4e6 / (W * H || 1))))
    canvas.width = W * D; canvas.height = H * D; x.imageSmoothingQuality = 'high'
    const size = Math.max(46, Math.min(W, H) * .15)
    kinds = Array.from({ length: SHARDS }, (_, kind) => SIZES.map((part) => ({ part, picture: shard(size * D * part, kind) })))
    stones = Array.from({ length: Math.round(Math.min(34, 14 + W / 60) * (slow ? .5 : 1)) }, (_, i) => stones[i] || stone(rand(-1.1, -.05) * H))
  }
  const draw = (now) => {
    frame = requestAnimationFrame(draw)
    const step = Math.min(.05, (now - last) / 1000), time = (now - startedAt) / 1000
    pace += (Math.min(200, now - last) - pace) * .08
    last = now
    if (!slow && ++seen > 12 && pace > 27) { slow = true; measure(); onSlow?.() }
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, canvas.width, canvas.height); x.scale(D, D)
    while (hits.length && time >= hits[0][0]) {
      const [when, where, count] = hits.shift(), from = places()[where]
      if (time - when > .5 || !from) continue
      for (let i = 0; i < count; i++) {
        const angle = rand(0, Math.PI * 2), speed = rand(.15, 1) * Math.min(W, H) * 1.5
        sparks.push({ x: from.x + (where === 'words' ? rand(-.4, .4) * from.w : 0), y: from.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed * .8, life: rand(.5, 1.5), age: 0, size: rand(3, 13) })
      }
    }
    if (time > TIMES.king) for (const s of stones) {
      s.y += s.speed * step; s.x += s.drift * step; s.turn += s.spin * step; s.roll += s.rollBy * step
      if (s.y > H * 1.12) Object.assign(s, stone(-.12 * H))
      const { part, picture } = kinds[s.kind].find((one) => one.part >= s.size - .02) || kinds[s.kind].at(-1), w = picture.width / D * s.size / part, h = picture.height / D * s.size / part
      x.save(); x.translate(s.x, s.y); x.rotate(s.turn); x.scale(.35 + .65 * Math.abs(Math.cos(s.roll)), 1); x.globalAlpha = .72 + .28 * s.near
      x.drawImage(picture, -w / 2, -h / 2, w, h); x.restore()
      const glint = Math.max(0, Math.cos(s.roll * 1.7)) ** 24
      if (glint > .05) { x.globalCompositeOperation = 'lighter'; x.globalAlpha = glint; const g = h * .9; x.drawImage(dot, s.x - g / 2, s.y - g / 2, g, g); x.globalCompositeOperation = 'source-over' }
    }
    x.globalCompositeOperation = 'lighter'
    sparks = sparks.filter((s) => (s.age += step) < s.life)
    for (const s of sparks) {
      s.vx *= 1 - 2.2 * step; s.vy = s.vy * (1 - 2.2 * step) + H * .35 * step; s.x += s.vx * step; s.y += s.vy * step
      const left = 1 - s.age / s.life, size = s.size * (.5 + left)
      x.globalAlpha = left; x.drawImage(dot, s.x - size, s.y - size, size * 2, size * 2)
    }
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1
  }
  measure()
  window.addEventListener('resize', measure)
  frame = requestAnimationFrame(draw)
  return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', measure) }
}
