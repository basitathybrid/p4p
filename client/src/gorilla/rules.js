// When the gorilla may come, and how he is drawn.

// Not for somebody who asked their device for less movement, or on a slow or saving connection.
export function mayPlay({ still = false, connection = null } = {}) {
  return !still && !connection?.saveData && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType)
}

// Whether the app was just opened. `seen`: when this window last had the player, nothing for a new one. A page that
// loads again is not an opening; coming back to an app that waited in the background for a while is.
const AWAY_MS = 30 * 60 * 1000
export const isOpening = (seen, now = Date.now()) => !Number(seen) || now - Number(seen) >= AWAY_MS

// How finely it is drawn: sharp, but never more points than an ordinary phone or computer can move.
const MOST_POINTS = 2600000
export const sharpness = (width, height, ratio = 1) => Math.min(2.5, Math.max(1, ratio), Math.max(.75, Math.sqrt(MOST_POINTS / (width * height))))

// Where he comes out: the room's logo, or the middle of the screen when it is out of sight.
export function startPlace(rect, width, height) {
  if (rect && rect.width > 0 && rect.bottom > 0 && rect.top < height) return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
  return { x: width / 2 - 30, y: height / 2 - 30, w: 60, h: 60 }
}
