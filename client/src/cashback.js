// Cashback: amounts, days and the words around them.

export const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond']

const atNoon = (date) => new Date(`${date}T12:00:00Z`)

// "2027-02-01" -> "February 1"
export function dayName(date) {
  return atNoon(date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' })
}

// "2027-02-01" -> "Feb 1", with the year when it is not the year of `today`.
export function shortDate(date, today = date) {
  const sameYear = date.slice(0, 4) === today.slice(0, 4)
  return atNoon(date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

export function formatCashback(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function formatDeposits(value) {
  const amount = Number(value || 0)
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`
}

// The sentence under the player's cashback.
export function cashbackNote(current) {
  if (!current.counting) return `Cashback starts on ${dayName(current.startsOn)}. You will get part of every deposit back.`
  if (current.limited) return `You reached the limit of ${formatDeposits(current.limit)} for now. You earn again after ${dayName(current.endsOn)}.`
  if (current.welcomeUntil) return `Welcome Month: every deposit earns ${current.rateNow}% until ${dayName(current.welcomeUntil)}.`
  return `You're ${current.tier}, so you earn ${current.rateNow}% on your next deposit.`
}

// $1.05 at 100 points for $1 is 105 points, as the server counts them.
export const cashbackPoints = (value, pointsPerDollar) => Math.floor((Math.round(Number(value || 0) * 100) * Number(pointsPerDollar || 0)) / 100)

const formatPoints = (points) => `${points.toLocaleString('en-US')} ${points === 1 ? 'point' : 'points'}`

// How a deposit's cashback came about: "5%", or "$2,000 at 1% + $500 at 2%" when it crossed tiers.
export function rateText(row) {
  const parts = row.parts.length === 1 ? `${row.parts[0].rate}%` : row.parts.map((part) => `${formatDeposits(part.amount)} at ${part.rate}%`).join(' + ')
  return row.limited ? `${parts}, up to the limit` : parts
}

// `due` is the part that became points; the rest was loaded into the game by staff, as before.
export function depositStatus(row, pointsPerDollar) {
  const points = `+${formatPoints(cashbackPoints(row.due, pointsPerDollar))}`
  if (row.due <= 0) return 'Loaded into your game'
  return row.due < row.cashback ? `${points}, the rest was loaded` : points
}

// ---------- Settings form (everything typed is text) ----------

export function toDraft(settings, suggestedStart) {
  return {
    enabled: settings.enabled,
    rates: Object.fromEntries(TIERS.map((tier) => [tier, String(settings.rates[tier])])),
    monthlyLimit: settings.monthlyLimit === null ? '' : String(settings.monthlyLimit),
    startDate: settings.startDate || suggestedStart,
  }
}

export const isRunning = (settings, today) => settings.enabled && Boolean(settings.startDate) && settings.startDate <= today

export function draftProblem(draft, { today, running = false }) {
  for (const tier of TIERS) {
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(draft.rates[tier]) || Number(draft.rates[tier]) > 20) return `The ${tier} rate must be a number from 0 to 20.`
  }
  if (draft.monthlyLimit && (!/^\d{1,7}$/.test(draft.monthlyLimit) || Number(draft.monthlyLimit) < 1 || Number(draft.monthlyLimit) > 1000000)) {
    return 'The limit must be a whole number from 1 to 1,000,000.'
  }
  if (draft.enabled && !running && !(draft.startDate >= today)) return 'Choose a start day from today on.'
  return ''
}

export function fromDraft(draft) {
  return {
    enabled: draft.enabled,
    rates: Object.fromEntries(TIERS.map((tier) => [tier, Number(draft.rates[tier])])),
    monthlyLimit: draft.monthlyLimit ? Number(draft.monthlyLimit) : null,
    startDate: draft.startDate,
  }
}
