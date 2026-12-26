// What a picture nobody has made a scene for is like, so the automatic scene can suit it: how much
// gold and neon there is, how dark it is, and its main colour. Every answer runs from 0 to 1.

const clamp = (value) => Math.min(1, Math.max(0, value))
const PLAIN = [0.6, 0.45, 0.9]

export function lookOf(pixels) {
  const count = pixels.length / 4
  let gold = 0
  let neon = 0
  let light = 0
  const colour = [0, 0, 0]
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255]
    const high = Math.max(r, g, b)
    const vivid = high - Math.min(r, g, b)
    const grey = r * 0.3 + g * 0.59 + b * 0.11
    light += grey
    if (r - b > 0.35 && g > b && grey > 0.35) gold += 1
    else if (vivid > 0.35 && high > 0.4) neon += 1
    colour[0] += r * vivid
    colour[1] += g * vivid
    colour[2] += b * vivid
  }
  const most = Math.max(...colour)
  return {
    gold: clamp(gold / count / 0.04),
    neon: clamp(neon / count / 0.06),
    dark: clamp((0.62 - light / count) / 0.25),
    // Almost no colour in it: the app's own purple.
    tint: most / count < 0.01 ? PLAIN : colour.map((part) => part / most),
  }
}

// Safari now and then hands over an empty picture although it says it is ready. Nothing in it is
// brighter than almost black then.
export function isEmpty(pixels) {
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] > 0 && Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 12) return false
  }
  return true
}
