// The day of the week on which points can be claimed, from 5 AM to 5 AM Eastern. `claim` comes
// from the server: { day, open, opensAt, closesAt }, with day 0 (Sunday) to 6, or null for every day.

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Right also when the page stays open past 5 AM: the server's answer is only its starting point.
export function isClaimOpen(claim, now = Date.now()) {
  if (!claim || claim.day === null) return true
  if (now >= Date.parse(claim.opensAt)) return true
  return claim.open && now < Date.parse(claim.closesAt)
}

// "2d 14h", "14h 5m", "5m"
export function timeLeft(until, now = Date.now()) {
  const minutes = Math.max(1, Math.ceil((Date.parse(until) - now) / 60000))
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60)]
  if (days) return `${days}d ${hours}h`
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

// The small line on the Claim Rewards button. Empty while unknown, and when every day is open.
export function claimHint(claim, now = Date.now()) {
  if (!claim || claim.day === null) return ''
  return isClaimOpen(claim, now) ? 'Open now' : `Opens in ${timeLeft(claim.opensAt, now)}`
}

export function claimHours(day) {
  return `${DAY_NAMES[day]} 5 AM to ${DAY_NAMES[(day + 1) % 7]} 5 AM Eastern time`
}
