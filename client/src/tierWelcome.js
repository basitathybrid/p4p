// The free tier (Diamond Welcome Month, Silver Days, Gold Month...) on customer screens. The
// session's tierWelcome says whether it is on, and only for players it lifts;
// a tier set by hand by a supervisor still wins, so those players see their own tier.

export function welcomeFor(usage) {
  const welcome = usage?.tier_welcome
  if (!welcome?.active || usage?.tier_override) return null
  return welcome
}

// What it is called on small places: "Welcome Month", "Silver Days".
export const welcomeName = (welcome) => (welcome?.name || 'Diamond Welcome Month').replace('Diamond Welcome', 'Welcome')
export const welcomeTier = (welcome) => welcome?.tier || 'Diamond'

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

// The planned Welcome Month this player is waiting for, or null.
export function countdownFor(usage) {
  const welcome = usage?.tier_welcome
  return !welcome?.active && welcome?.planned ? welcome.planned : null
}

// Days, hours, minutes and seconds until `startsAt`; null once it has come.
export function timeUntil(startsAt, now = Date.now()) {
  const seconds = Math.ceil((Date.parse(startsAt || '') - now) / 1000)
  if (!(seconds > 0)) return null
  return {
    days: Math.floor(seconds / 86400),
    hours: Math.floor(seconds / 3600) % 24,
    minutes: Math.floor(seconds / 60) % 60,
    seconds: seconds % 60,
  }
}

// What an approved player can still set up before it starts. `birthday` is their birthday status,
// or null when that is off or not loaded.
export function setupSteps({ hasPhoto, birthday }) {
  const steps = [
    { key: 'account', label: 'Account approved', done: true },
    { key: 'photo', label: 'Add your photo', done: Boolean(hasPhoto), to: '/customer/settings' },
  ]
  if (birthday) steps.push({ key: 'birthday', label: 'Set up Birthday Rewards', done: ['pending', 'verified'].includes(birthday.status), to: '/customer/birthday' })
  return steps
}

// How long a free tier lasts, as the staff page asks for it: a number of days, or of months that
// end on the same day of a later month (Jan 1 and 1 month: until Feb 1), as they always have.
export const MAX_LENGTH = { days: 92, months: 3 }

export function endAfter(startsOn, amount, unit) {
  const [year, month, day] = startsOn.split('-').map(Number)
  if (unit === 'days') return new Date(Date.UTC(year, month - 1, day + amount - 1)).toISOString().slice(0, 10)
  const lastDay = new Date(Date.UTC(year, month - 1 + amount + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + amount, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

export function lengthBetween(startsOn, endsOn) {
  for (let amount = 1; amount <= MAX_LENGTH.months; amount += 1) {
    if (endAfter(startsOn, amount, 'months') === endsOn) return { amount, unit: 'months' }
  }
  return { amount: Math.round((Date.parse(endsOn) - Date.parse(startsOn)) / 86400000) + 1, unit: 'days' }
}
