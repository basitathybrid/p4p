// When the gorilla may come, and how he is drawn.

// Not for somebody who asked their device for less movement, or on a slow or saving connection.
export function mayPlay({ still = false, connection = null } = {}) {
  return !still && !connection?.saveData && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType)
}

// The owner's rule (2026-12-30): closed and opened again he always comes; an app that was left open he greets again after
// three hours. `cameAt`: the last time on this device; a time in the future (the clock was changed) does not keep him away.
const AGAIN_MS = 3 * 60 * 60 * 1000
export const isDue = (cameAt, now = Date.now()) => !Number(cameAt) || Number(cameAt) > now || now - Number(cameAt) >= AGAIN_MS

// Whether a page that loads is the app being opened, and not the same visit going on: a refresh, a link, the way back.
// `leftAt`: when the page before it in this window moved on by itself; a closed app leaves nothing.
const MOVE_MS = 10000
export const isOpened = ({ leftAt, wentBack }, now = Date.now()) => !Number(leftAt) || (!wentBack && Math.abs(now - Number(leftAt)) >= MOVE_MS)

// How finely it is drawn: sharp, but never more points than an ordinary phone or computer can move.
const MOST_POINTS = 2600000
export const sharpness = (width, height, ratio = 1) => Math.min(2.5, Math.max(1, ratio), Math.max(.75, Math.sqrt(MOST_POINTS / (width * height))))

// Where he comes out: the room's logo, or the middle of the screen when it is out of sight.
export function startPlace(rect, width, height) {
  if (rect && rect.width > 0 && rect.bottom > 0 && rect.top < height) return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
  return { x: width / 2 - 30, y: height / 2 - 30, w: 60, h: 60 }
}
