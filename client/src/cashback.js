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
  if (!current.counting && current.amount > 0) return `Paused for now. Deposits earn cashback again from ${dayName(current.startsOn)}, and what you earned stays yours.`
  if (!current.counting) return `Cashback starts on ${dayName(current.startsOn)}. You will get part of every deposit back.`
  if (current.limited) return `You reached the limit of ${formatDeposits(current.limit)} in 30 days. You earn again as older cashback passes 30 days.`
  return `You're ${current.tier}, so you earn ${current.rateNow}% on your next deposit.`
}

export function waitingText(due) {
  return due > 0 ? `${formatCashback(due)} is on its way to your game account.` : ''
}

// How a deposit's cashback came about: "5%", or "$2,000 at 1% + $500 at 2%" when it crossed tiers.
export function rateText(row) {
  const parts = row.parts.length === 1 ? `${row.parts[0].rate}%` : row.parts.map((part) => `${formatDeposits(part.amount)} at ${part.rate}%`).join(' + ')
  return row.limited ? `${parts}, up to the limit` : parts
}

export function depositStatus(row) {
  if (row.due <= 0) return { text: 'Loaded', tone: 'completed' }
  return { text: row.due < row.cashback ? `${formatCashback(row.due)} on its way` : 'On its way', tone: 'pending' }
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

// The day after a running Welcome Month, else today.
export function suggestStart({ welcome, today }) {
  if (!welcome) return today
  const day = atNoon(welcome.endsOn)
  day.setUTCDate(day.getUTCDate() + 1)
  return day.toISOString().slice(0, 10)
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
