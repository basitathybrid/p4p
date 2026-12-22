// The filters on Player Details, shared by supervisors and staff.
export const EMPTY_PLAYER_FILTERS = {
  search: '', tier: '', status: '', transactionType: '',
  minVolume: '', maxVolume: '', minCount: '', maxCount: '',
  lastActivityFrom: '', lastActivityTo: '', signupFrom: '', signupTo: '',
}

const FILTER_FIELDS = [
  ['tier'], ['status'], ['transactionType'], ['minVolume', 'maxVolume'], ['minCount', 'maxCount'],
  ['lastActivityFrom', 'lastActivityTo'], ['signupFrom', 'signupTo'],
]

// How many filters are in use besides the search box, so the Filters button can say so while
// they are folded away. A from/to pair counts once.
export function activeFilterCount(filters) {
  return FILTER_FIELDS.filter((keys) => keys.some((key) => filters[key] !== '')).length
}

// Colour for a transaction's status in a player's history.
export function transactionTone(status) {
  const value = String(status || '').trim().toLowerCase()
  if (value === 'completed') return 'green'
  if (value === 'pending') return 'orange'
  if (['failed', 'reject', 'rejected', 'expired', 'cancelled', 'canceled'].includes(value)) return 'red'
  return 'grey'
}
