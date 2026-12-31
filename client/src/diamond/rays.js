// The turning rays behind the king, painted once on a small picture that the page makes large. As a CSS background they
// were a picture of several thousand pixels each way on a phone, which cost its memory and made it stutter.
const SIZE = 800
const TURN = 24 // degrees, then the same again
// [degrees, violet, gold]: how strong each light is there; between two lines it goes evenly.
const LIGHT = [[0, .2, 0], [3, .2, 0], [6, 0, 0], [11, 0, 0], [13, 0, .13], [15, 0, .13], [18, 0, 0], [22, 0, 0], [TURN, .2, 0]] // no hard edge: it would show steps when made large
const FADE = [[0, 1], [.069, 1], [.448, .5], [1, 0]] // from the middle to the edge
const between = (stops, at, index) => {
  const next = stops.findIndex(([place]) => place > at)
  if (next < 1) return stops.at(-1)[index]
  const [from, to] = [stops[next - 1], stops[next]]
  return from[index] + (to[index] - from[index]) * (at - from[0]) / (to[0] - from[0])
}

let picture = null
export function raysPicture() {
  if (picture) return picture
  picture = new ImageData(SIZE, SIZE)
  const violets = [], golds = [], fades = []
  for (let i = 0; i < TURN * 20; i++) { violets.push(between(LIGHT, i / 20, 1)); golds.push(between(LIGHT, i / 20, 2)) }
  for (let i = 0; i <= SIZE; i++) fades.push(between(FADE, i / SIZE, 1))
  for (let y = 0, at = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, at += 4) {
    const dx = x + .5 - SIZE / 2, dy = y + .5 - SIZE / 2, far = Math.sqrt(dx * dx + dy * dy) / (SIZE / 2)
    if (far >= 1) continue
    const slot = Math.floor(((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % TURN) * 20) % violets.length
    const gold = golds[slot] > 0, strong = (gold ? golds[slot] : violets[slot]) * fades[Math.round(far * SIZE)]
    picture.data.set(gold ? [255, 196, 80] : [190, 120, 255], at)
    picture.data[at + 3] = strong * 255 + Math.random() // no visible steps in the dark
  }
  return picture
}

export function paintRays(canvas) {
  canvas.width = canvas.height = SIZE
  canvas.getContext('2d').putImageData(raysPicture(), 0, 0)
}
