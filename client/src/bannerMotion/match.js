import SIGNATURES from './signatures.js'

// Which scene belongs to a banner is told from the picture itself: a tiny grey copy of it is
// compared with the known banners. So the same banner uploaded again, saved at another size or
// in another game room, still moves, and any other picture simply stays still.

export const GRID = [24, 8]
const MAX_DIFFERENCE = 16

export function greys(pixels) {
  const out = []
  for (let i = 0; i < pixels.length; i += 4) out.push(Math.round(pixels[i] * 0.3 + pixels[i + 1] * 0.59 + pixels[i + 2] * 0.11))
  return out
}

export const toHex = (values) => values.map((value) => Math.min(255, value).toString(16).padStart(2, '0')).join('')

export function difference(values, hex) {
  if (values.length * 2 !== hex.length) return Infinity
  return values.reduce((sum, value, i) => sum + Math.abs(value - parseInt(hex.slice(i * 2, i * 2 + 2), 16)), 0) / values.length
}

export function matchScene(values, signatures = SIGNATURES) {
  let best = null
  for (const [scene, hex] of Object.entries(signatures)) {
    const away = difference(values, hex)
    if (away <= MAX_DIFFERENCE && (!best || away < best.away)) best = { scene, away }
  }
  return best?.scene || null
}
