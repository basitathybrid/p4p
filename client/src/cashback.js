import { EASTERN_TIME_ZONE } from './easternTime.js'

// Cashback: months, amounts and the words around them.

export const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond']

export function easternMonth(now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: EASTERN_TIME_ZONE }).slice(0, 7)
}

const atNoon = (date) => new Date(`${date}T12:00:00Z`)

// "2027-02" -> "February", or "February 2026" when it is not this year's.
export function monthName(month, now = null) {
  const sameYear = !now || month.slice(0, 4) === easternMonth(now).slice(0, 4)
  return atNoon(`${month}-01`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) })
}

// "2027-02-01" -> "February 1"
export function dayName(date) {
  return atNoon(date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' })
}

export function nextMonthStart(month) {
  const [year, number] = month.split('-').map(Number)
  return dayName(new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10))
}

export function formatCashback(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function formatDeposits(value) {
  const amount = Number(value || 0)
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`
}

// The sentence under this month's cashback, for the player.
export function cashbackNote(current) {
  const month = monthName(current.month)
  if (!current.counting && current.amount > 0) return `Paused for now. Deposits earn cashback again from ${dayName(current.startsOn)}, and what you built up stays.`
  if (!current.counting) return `Cashback starts on ${dayName(current.startsOn)}. You will get part of every deposit back.`
  if (current.limited) return `You reached this month's limit of ${formatDeposits(current.limit)}. It is loaded to your game account after ${month} ends.`
  return `You're earning ${current.rateNow}% on each deposit now. Loaded to your game account after ${month} ends.`
}

// What is owed from finished months, or ''.
export function waitingText(months) {
  const due = months.filter((row) => row.due > 0)
  if (!due.length) return ''
  const total = due.reduce((sum, row) => sum + Math.round(row.due * 100), 0) / 100
  return `${formatCashback(total)} from ${due.length === 1 ? monthName(due[0].month) : 'earlier months'} is on its way to your game account.`
}

export function monthStatus(row) {
  if (row.due > 0) return { text: row.paid > 0 ? `${formatCashback(row.paid)} paid, ${formatCashback(row.due)} on its way` : 'On its way', tone: 'pending' }
  return { text: 'Paid', tone: 'completed' }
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

// The day after a running Welcome Month, else the 1st of next month.
export function suggestStart({ welcome, nextMonth }) {
  if (!welcome) return nextMonth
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
    return 'The monthly limit must be a whole number from 1 to 1,000,000.'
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
