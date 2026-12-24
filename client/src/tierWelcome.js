// Diamond Welcome Month on customer screens. The session's tierWelcome says whether it is on;
// a tier set by hand by a supervisor still wins, so those players see their own tier.

export function welcomeFor(usage) {
  const welcome = usage?.tier_welcome
  if (!welcome?.active || usage?.tier_override) return null
  return welcome
}

// "2027-01-10" -> "Jan 10"
export function shortDate(dateString) {
  if (!dateString) return ''
  return new Date(`${dateString}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

// Tiers start again on the 1st, so a welcome month that ends with the calendar month leads
// straight into everyone's fresh start at Bronze.
export function endsWithMonth(endsOn) {
  if (!endsOn) return false
  const next = new Date(`${endsOn}T12:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  return next.getUTCDate() === 1
}

export function afterWelcomeText(welcome) {
  return endsWithMonth(welcome.endsOn)
    ? 'After that a new month starts, and everyone begins at Bronze.'
    : `After ${shortDate(welcome.endsOn)} you move to the tier you've earned.`
}

// How far through the month we are, 0 to 100.
export function elapsedPercent(welcome, now = Date.now()) {
  const start = Date.parse(welcome?.startedAt || '')
  const end = Date.parse(welcome?.endsAt || '')
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0
  return Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100))
}

export function daysLeftLabel(welcome) {
  const days = Number(welcome?.daysLeft || 0)
  return `${days} ${days === 1 ? 'day' : 'days'} left`
}
