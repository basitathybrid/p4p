// The "Deposit and earn" card on the player's home page: what their next deposit gives them.
import { cashbackNote, dayName, formatCashback, shortDate, waitingText } from './cashback.js'

// `cashback` is the player's own answer from the API, or null when it is off; `welcome` is
// Welcome Month while it is on for them. Null when there is nothing to show.
export function homeEarn(cashback, welcome = null) {
  const current = cashback?.enabled ? cashback.current : null
  const tiles = []
  const offers = []
  if (current?.rateNow > 0) {
    let note = current.since ? `${formatCashback(current.amount)} earned since ${shortDate(current.since)}` : ''
    // Something the player must know, so small screens show it too.
    const mustShow = !current.counting || current.limited
    if (mustShow) note = cashbackNote(current)
    else offers.push(`${current.rateNow}% cashback on every deposit`)
    tiles.push({ key: 'cashback', icon: 'money', to: '/customer/cashback', big: `${current.rateNow}% cashback`, text: 'on every deposit', note, mustShow })
  }
  const waiting = waitingText(cashback?.due)
  if (!tiles.length && !waiting) return null
  const tier = current?.tier
  if (welcome && tier === 'Diamond' && offers.length) {
    return { welcome: true, title: offers.join(' + '), who: `Diamond Welcome Month · until ${dayName(welcome.endsOn)}`, tiles, waiting }
  }
  return { welcome: false, title: tiles.length ? 'Deposit and earn' : 'Cashback', who: tiles.length ? `Your ${tier} rewards` : '', tiles, waiting }
}
