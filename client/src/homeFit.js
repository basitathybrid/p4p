// Phones and tablets: the home page fills the whole screen. Computers keep the framed page.
export const FULL_SCREEN = '(max-width: 1024px), (pointer: coarse) and (max-width: 1366px)'

// The narrowest the design may be drawn, so nothing is squeezed when it is enlarged.
export function narrowest(width, height) {
  if (width > height) return Math.min(width, 820)
  return Math.min(width, width > 600 ? 620 : 340)
}

// The largest scale at which the design, drawn as wide as the screen needs (width / scale),
// is still no taller than the screen. `heightAt` gives the design's height at a drawn width.
export function fillScale({ width, height, heightAt }) {
  let low = 0.2
  let high = width / narrowest(width, height)
  if (heightAt(width / high) * high <= height) return high
  for (let step = 0; step < 10; step += 1) {
    const middle = (low + high) / 2
    if (heightAt(width / middle) * middle <= height) low = middle
    else high = middle
  }
  return low
}
