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

// How many filters are in use besides the search box, so the Filters button can say so while
// they are folded away. A from/to pair counts once.
export function activeFilterCount(filters, fields = FILTER_FIELDS) {
  return fields.filter((keys) => keys.some((key) => filters[key] !== '')).length
}

// The buttons above the supervisor's list, each with its own number. "Left" (deleted the room from
// their list) only shows when there is somebody in it.
export function statusChips(players, chosen = '') {
  const count = (value) => playersWithStatus(players, value).length
  return [['', 'All'], ['pending_review', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['left', 'Left']]
    .map(([value, label]) => ({ value, label, count: count(value) }))
    .filter((chip) => chip.value !== 'left' || chip.count > 0 || chosen === 'left')
}

export function playersWithStatus(players, status) {
  return status ? players.filter((player) => player.status === status) : players
}

// Colour for a transaction's status in a player's history.
export function transactionTone(status) {
  const value = String(status || '').trim().toLowerCase()
  if (value === 'completed') return 'green'
  if (value === 'pending') return 'orange'
  if (['failed', 'reject', 'rejected', 'expired', 'cancelled', 'canceled'].includes(value)) return 'red'
  return 'grey'
}
