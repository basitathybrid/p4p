// Words and times of the strikes, for VAs (server/chatStrikes.js) and supervisors (server/supervisorStrikes.js).
export const when = (at) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function long(seconds) {
  if (seconds < 60) return `${seconds} sec`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 10 && seconds % 60) return `${minutes} min ${seconds % 60} sec`
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

// The same names as in server/supervisorStrikes.js.
export const REQUESTS = {
  credit: { name: 'Game credit', waiting: 'A game credit request is waiting', to: '/supervisor/game-credit?tab=requests' },
  account: { name: 'Game account', waiting: 'A game account request is waiting', to: '/supervisor/game-accounts' },
  signup: { name: 'Member approval', waiting: 'A new player is waiting for approval', to: '/supervisor/approvals' },
  help: { name: 'VA call for a manager', waiting: 'A VA is waiting for a manager', to: '/supervisor/chat' },
}

export const WARNING_SECONDS = 7 * 60

// The request closest to a strike, the seconds that are left and how many others are as late.
// `items` have `since`, the moment they began to wait.
export function strikeWarning(items, limit, now) {
  const late = items.map((item) => ({ item, waited: Math.floor((now - item.since) / 1000) }))
    .filter(({ item, waited }) => REQUESTS[item.kind] && waited >= WARNING_SECONDS && waited < limit)
    .sort((a, b) => b.waited - a.waited)
  return late.length ? { item: late[0].item, secondsLeft: limit - late[0].waited, others: late.length - 1 } : null
}
