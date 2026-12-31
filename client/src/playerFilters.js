import { rangeText, shortDay } from './roomNumbers.js'

// The filters on Player Details (supervisors and staff) and All Transactions (supervisors).
export const EMPTY_PLAYER_FILTERS = {
  search: '', tier: '', status: '', transactionType: '',
  minVolume: '', maxVolume: '', minCount: '', maxCount: '',
  lastActivityFrom: '', lastActivityTo: '', signupFrom: '', signupTo: '',
}

const FILTER_FIELDS = [
  ['tier'], ['status'], ['transactionType'], ['minVolume', 'maxVolume'], ['minCount', 'maxCount'],
  ['lastActivityFrom', 'lastActivityTo'], ['signupFrom', 'signupTo'],
]

export const EMPTY_TRANSACTION_FILTERS = { search: '', type: '', status: '', dateFrom: '', dateTo: '' }
export const TRANSACTION_FILTER_FIELDS = [['type'], ['status'], ['dateFrom', 'dateTo']]

// Which days the deposit total above All Transactions is for.
export function depositDaysText({ from, to, isToday }) {
  if (isToday) return 'today'
  if (from && to) return from === to ? `on ${shortDay(from, true)}` : rangeText({ from, to })
  return from ? `since ${shortDay(from, true)}` : `up to ${shortDay(to, true)}`
}

// How many filters are in use besides the search box, so the Filters button can say so while
// they are folded away. A from/to pair counts once.
export function activeFilterCount(filters, fields = FILTER_FIELDS) {
  return fields.filter((keys) => keys.some((key) => filters[key] !== '')).length
}

// The buttons above the supervisor's list, each with its own number. "Disabled" and "Left" (deleted the
// room from their list) only show when there is somebody in them.
export function statusChips(players, chosen = '') {
  const count = (value) => playersWithStatus(players, value).length
  return [['', 'All'], ['pending_review', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['disabled', 'Disabled'], ['left', 'Left']]
    .map(([value, label]) => ({ value, label, count: count(value) }))
    .filter((chip) => !['disabled', 'left'].includes(chip.value) || chip.count > 0 || chosen === chip.value)
}

// Accounts disabled after 30 days without a load are only in their own list (Damian, 2026-12-31).
export function playersWithStatus(players, status) {
  if (status === 'disabled') return players.filter((player) => player.disabled)
  return players.filter((player) => !player.disabled && (!status || player.status === status))
}

// Colour for a transaction's status in a player's history.
export function transactionTone(status) {
  const value = String(status || '').trim().toLowerCase()
  if (value === 'completed') return 'green'
  if (value === 'pending') return 'orange'
  if (['failed', 'reject', 'rejected', 'expired', 'cancelled', 'canceled'].includes(value)) return 'red'
  return 'grey'
}
