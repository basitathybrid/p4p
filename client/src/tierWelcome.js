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

// What happens when it ends: deposits made during Welcome Month decide the tier, and it is
// kept until tierUntil.
export function afterWelcomeText(welcome) {
  return `After ${shortDate(welcome.endsOn)} you move to the tier you've earned${welcome.tierUntil ? `, and keep it until ${shortDate(welcome.tierUntil)}` : ''}.`
}

export function keptTierText(kept) {
  return `${kept.tier} is yours until ${shortDate(kept.until)}, from your Welcome Month deposits.`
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
