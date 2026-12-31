// The words about this week's points in the free games: on the Games page and in the banner on Home.
// `data` is null until the first answer; `week` is null where the games give no points (useGamesWeek.js).
const number = (value) => Number(value || 0).toLocaleString('en-US')
const count = (value, one) => `${value} ${one}${value === 1 ? '' : 's'}`

// "2 days 5 hrs", "5 hrs 12 min", "12 min": what is left of the week.
export function timeLeft(endsAt, now = Date.now()) {
  const minutes = Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 60000))
  if (!Number.isFinite(minutes)) return ''
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60)]
  if (days) return hours ? `${count(days, 'day')} ${count(hours, 'hr')}` : count(days, 'day')
  return hours ? `${count(hours, 'hr')} ${minutes % 60} min` : `${minutes} min`
}

// The meter: { tier, won, target, percent }. A full one shows full until it is claimed, also when it is last week's.
function meter(week) {
  const target = week.ready && !week.left ? week.target || week.ready : week.target
  const won = week.ready && !week.left && !week.won ? target : Math.min(week.won, target)
  return { tier: week.tier, won: number(won), target: number(target), percent: target ? Math.min(100, Math.floor((won / target) * 100)) : 0 }
}

const START = { tier: 'Bronze', limit: 500, target: 500, won: 0, claimed: 0, left: 500, ready: 0, reason: null }

// The panel at the top of the Games page: { amount, meter, ready, title, text, strong }.
// `strong` is the part of the text that stands out.
export function gamesPanel(data, now = Date.now()) {
  const week = data ? data.week : START
  if (!week) return { amount: '', meter: null, ready: '', title: 'Free to play', text: 'These games are for practice only right now.', strong: '' }
  const amount = number(week.ready || (week.left > 0 ? week.target - (week.claimed || 0) : week.limit))
  const base = { amount, meter: meter(week), ready: week.ready ? number(week.ready) : '', strong: '' }
  if (week.ready) return { ...base, title: 'Your meter is full', text: 'Claim your points and they go into your balance.' }
  if (week.reason === 'week') {
    return { ...base, title: 'Bonus points maxed', ...(week.nextTier
      ? { text: `Become a ${week.nextTier} Member to unlock more.`, strong: `${week.nextTier} Member` }
      : { text: `New points in ${timeLeft(week.endsAt, now)}.` }) }
  }
  if (week.reason) return { ...base, title: ['locked', 'id'].includes(week.reason) ? 'Points are locked' : 'Bonus points maxed', text: week.message }
  return { ...base, title: week.endsAt ? `${timeLeft(week.endsAt, now)} left` : '', text: `Win all ${amount} points to claim them. What is not full by Monday 12 AM ET is gone.` }
}

const REASONS = { locked: 'Load $25 to unlock points', id: 'Verify birthday to unlock', week: 'All points won this week', bonus: 'Max rewards for this tier' }

// Under the numbers of the treasure meter: "68 Points to reward", or why there is nothing to win now.
function toReward(week, won, target) {
  if (week.ready) return { count: '', note: 'Ready to claim' }
  if (['locked', 'id'].includes(week.reason)) return { count: '', note: 'Points are locked' }
  if (week.reason === 'week') return { count: '', note: 'Reward claimed' }
  if (week.reason) return { count: '', note: week.nextTier ? `Reach ${week.nextTier} for more` : 'Max for this tier' }
  const left = Math.max(0, target - won)
  return { count: number(left), note: `${left === 1 ? 'Point' : 'Points'} to reward` }
}

export function bannerStanding(data, now = Date.now()) {
  const week = data ? data.week : START
  if (!week) return { tier: '', won: '', limit: '', percent: 0, ready: '', count: '', note: '', text: 'Free to play' }
  const { tier, won, target, percent } = meter(week)
  return {
    tier, won, limit: week.target ? target : '', percent, ready: week.ready ? number(week.ready) : '', ...toReward(week, week.won, week.target),
    text: week.ready ? `${number(week.ready)} points to claim` : REASONS[week.reason] || (week.endsAt ? `${timeLeft(week.endsAt, now)} left` : ''),
  }
}
