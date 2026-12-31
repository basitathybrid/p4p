// Diamonds that fall past, and gold sparks at every hit, on one see-through canvas over the king and behind the words.
import { TIMES } from './times'

const SHARDS = 5
const rand = (a, b) => a + Math.random() * (b - a)

// A long cut stone, drawn once per kind: light and dark faces with a bright edge.
function shard(size, kind) {
  const canvas = document.createElement('canvas'), wide = size * [.42, .5, .36, .58, .46][kind]
  canvas.width = Math.ceil(wide) + 8; canvas.height = Math.ceil(size) + 8
  const x = canvas.getContext('2d'), W = canvas.width, H = canvas.height, m = W / 2
  const top = [m + wide * .1, 4], bottom = [m - wide * .08, H - 4], a = H * [.3, .38, .26, .4, .34][kind], b = H * [.66, .6, .72, .64, .7][kind]
  const [l1, l2, r1, r2, c1, c2] = [[4, a], [7, b], [W - 7, a * .92], [W - 4, b * .95], [m - wide * .12, a * 1.12], [m + wide * .08, b * .97]]
  const face = (points, from, to) => {
    const light = x.createLinearGradient(points[0][0], points[0][1], points.at(-1)[0], points.at(-1)[1] + 1)
    light.addColorStop(0, from); light.addColorStop(1, to)
    x.beginPath(); points.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.closePath()
    x.fillStyle = light; x.fill(); x.strokeStyle = 'rgba(244,232,255,.85)'; x.lineWidth = Math.max(1, size / 60); x.lineJoin = 'round'; x.stroke()
  }
  face([top, l1, c1], '#ffffff', '#b98cff')
  face([top, c1, r1], '#e4d2ff', '#7a3df0')
  face([l1, l2, c2, c1], '#a566ff', '#ecdcff')
  face([c1, c2, r2, r1], '#6a2ae6', '#c69bff')
  face([l2, bottom, c2], '#c5a2ff', '#5a22cf')
  face([c2, bottom, r2], '#8f4dff', '#ffffff')
  return canvas
}

function glow() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64
  const x = canvas.getContext('2d'), light = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  light.addColorStop(0, '#fffbe8'); light.addColorStop(.18, '#ffdc7a'); light.addColorStop(.5, 'rgba(240,140,16,.35)'); light.addColorStop(1, 'rgba(240,140,16,0)')
  x.fillStyle = light; x.fillRect(0, 0, 64, 64)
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
    D = slow ? 1 : Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(4e6 / (W * H || 1))))
    canvas.width = W * D; canvas.height = H * D
    const size = Math.max(46, Math.min(W, H) * .15)
    kinds = Array.from({ length: SHARDS }, (_, kind) => shard(size * D, kind))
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
      const picture = kinds[s.kind], w = picture.width / D * s.size, h = picture.height / D * s.size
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
