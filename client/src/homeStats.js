import { EASTERN_TIME_ZONE } from './easternTime.js'
import { isPathOn } from './roomFeaturePaths.js'

// What the four boxes on the player's home say, from the server's summary.

export function formatDollars(value) {
  const amount = Number(value || 0)
  const digits = Number.isInteger(amount) ? 0 : 2
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`
}

function formatCents(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

// What a points balance is worth, to the cent and never rounded up. '—' until both are known.
export function cashValue(points, pointsPerDollar) {
  if (points === null || points === undefined || !(pointsPerDollar > 0)) return '—'
  return formatCents(Math.floor((Number(points) * 100) / pointsPerDollar) / 100)
}

export const pointsRate = (pointsPerDollar) =>
  `${Number(pointsPerDollar).toLocaleString('en-US')} ${pointsPerDollar === 1 ? 'Point' : 'Points'} = $1.00 in Rewards`

const easternDay = (date) => date.toLocaleDateString('en-CA', { timeZone: EASTERN_TIME_ZONE })

export function depositWhen(value, now = new Date()) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const time = date.toLocaleTimeString('en-US', { timeZone: EASTERN_TIME_ZONE, hour: 'numeric', minute: '2-digit' })
  const daysAgo = Math.round((Date.parse(easternDay(now)) - Date.parse(easternDay(date))) / 86400000)
  if (daysAgo === 0) return `Today, ${time}`
  if (daysAgo === 1) return `Yesterday, ${time}`
  const sameYear = easternDay(now).slice(0, 4) === easternDay(date).slice(0, 4)
  return `${date.toLocaleDateString('en-US', { timeZone: EASTERN_TIME_ZONE, month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}, ${time}`
}

function depositStatus(status) {
  const value = String(status || '').trim().toLowerCase()
  const text = value ? value[0].toUpperCase() + value.slice(1) : 'Pending'
  if (value === 'completed') return { text, tone: 'good' }
  if (!value || ['pending', 'processing'].includes(value)) return { text, tone: 'waiting' }
  return { text, tone: 'bad' }
}

// points: the newest balance the page has (missions refresh it); falls back to the summary's.
// A box whose page is switched off for the room keeps its number but links nowhere.
export function buildHomeStats(summary, { points = null, features = {}, periodDays = 30, now = new Date() } = {}) {
  const loaded = Boolean(summary)
  const balance = points ?? summary?.points ?? null
  const creditOn = isPathOn(features, '/customer/game-credit')
  const missionsOn = isPathOn(features, '/customer/missions')
  const worth = Math.floor(Number(balance || 0) / (Number(summary?.pointsPerDollar) || Infinity))
  const rewards = summary?.rewards || { total: 0, thisMonth: 0 }
  const period = summary?.periodDeposits || { amount: 0, count: 0 }
  const last = summary?.lastDeposit || null
  const claim = creditOn ? { to: '/customer/game-credit', text: 'Claim credit' } : null
  const missions = missionsOn ? { to: '/customer/missions', text: 'See missions' } : null
  const status = last ? depositStatus(last.status) : null

  return [
    {
      key: 'points', label: 'Points Balance', icon: 'coins',
      value: balance === null ? '—' : Number(balance).toLocaleString('en-US'),
      note: creditOn && worth >= 1 ? `Worth ${formatDollars(worth)} game credit` : missionsOn ? 'Missions earn you points' : '',
      link: worth >= 1 ? (claim || missions) : (missions || claim),
    },
    {
      // Points are worth nothing in a room that does not turn them into game credit.
      key: 'rewards', label: creditOn ? 'Cash Value (Rewards)' : 'Rewards Earned', icon: 'trophy',
      value: !loaded ? '—' : creditOn ? cashValue(balance, summary.pointsPerDollar) : formatDollars(rewards.total),
      note: !loaded || !creditOn ? '' : rewards.total > 0 ? `${formatDollars(rewards.total)} claimed so far` : pointsRate(summary.pointsPerDollar),
      link: creditOn ? { to: '/customer/game-credit', text: 'Claim rewards' } : null,
    },
    {
      key: 'period', label: `Deposits, Current ${periodDays} Days`, icon: 'table',
      value: loaded ? formatCents(period.amount) : '—',
      note: !loaded ? '' : period.count > 0 ? `${period.count} deposit${period.count === 1 ? '' : 's'}` : 'Deposits count toward your tier',
      link: period.count > 0 ? { to: '/customer/transactions', text: 'See transactions' } : { to: '/customer/tiers', text: 'See tiers' },
    },
    {
      key: 'last', label: 'Last Deposit', icon: 'history',
      value: !loaded ? '—' : last ? formatCents(last.amount) : 'None yet',
      note: !loaded ? '' : last ? depositWhen(last.at, now) : 'Your first one shows here',
      status,
      link: last ? { to: '/customer/transactions', text: 'Details' } : { to: '/customer/games', text: 'See games' },
    },
  ]
}
