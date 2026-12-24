// The "Deposit and earn" card on the player's home page: what their next deposit gives them.
import { cashbackNote, dayName, formatCashback, formatDeposits, shortDate, waitingText } from './cashback.js'
import { formatPoints } from './depositPoints.js'

// `cashback` and `points` are the player's own answers from the API, or null when that part is
// off. Null when there is nothing to show.
export function homeEarn(cashback, points) {
  const current = cashback?.enabled ? cashback.current : null
  const tiles = []
  if (current?.rateNow > 0) {
    let note = current.since ? `${formatCashback(current.amount)} earned since ${shortDate(current.since)}` : ''
    if (!current.counting || current.limited) note = cashbackNote(current)
    tiles.push({ key: 'cashback', icon: 'money', to: '/customer/cashback', big: `${current.rateNow}% cashback`, text: 'on every deposit', note })
  }
  const each = points?.points[points.tier]
  if (each > 0) {
    const worth = each / points.pointsPerDollar
    tiles.push({
      key: 'points', icon: 'star', to: '/customer/missions', big: `${formatPoints(each)} points`,
      text: `on each deposit of ${formatDeposits(points.minDeposit)}+`,
      note: worth >= 0.01 ? `Worth ${formatCashback(worth)} in game credit` : '',
    })
  }
  const waiting = waitingText(cashback?.due)
  if (!tiles.length && !waiting) return null
  const tier = current?.tier || points?.tier
  let who = tiles.length ? `Your ${tier} rewards` : ''
  if (who && current?.welcomeUntil) who = `Welcome Month until ${dayName(current.welcomeUntil)}`
  return { title: tiles.length ? 'Deposit and earn' : 'Cashback', who, tiles, waiting }
}
