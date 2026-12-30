// When the gorilla jumps out of the banner: after a sign-in (seen.js), and once a day (US Eastern) for each
// player on this device.

import { EASTERN_TIME_ZONE } from '../easternTime.js'

export const today = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: EASTERN_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

// The player behind a sign-in, as a short number that says nothing about them. The same after a new sign-in.
export function playerMark(token) {
  let who = String(token || '')
  try {
    const { phone, gameRoomId } = JSON.parse(atob(who.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    if (phone) who = `${gameRoomId}:${phone}`
  } catch { /* the sign-in itself */ }
  let hash = 5381
  for (const letter of who) hash = (hash * 33 + letter.charCodeAt(0)) >>> 0
  return (hash % 1679616).toString(36)
}

export const seenMark = (token, now) => `${playerMark(token)}|${today(now)}`

// Not for somebody who asked their device for less movement, or on a slow or saving connection.
export function mayPlay({ still = false, connection = null } = {}) {
  return !still && !connection?.saveData && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType)
}

// How finely it is drawn: sharp, but never more points than an ordinary phone or computer can move.
const MOST_POINTS = 2600000
export const sharpness = (width, height, ratio = 1) => Math.min(2, Math.max(1, ratio), Math.max(.75, Math.sqrt(MOST_POINTS / (width * height))))

// Where he comes out: the banner if the player can see it, else a strip near the top.
export function startPlace(rect, width, height) {
  const seen = rect && rect.width > 0 && Math.min(rect.bottom, height) - Math.max(rect.top, 0) > rect.height * .5
  if (seen) return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
  const w = Math.min(width, 700)
  return { x: (width - w) / 2, y: height * .12, w, h: w * .42 }
}
