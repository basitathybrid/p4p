// The line under the mini games banner on Home. `data` is null until the first answer; `week` is null
// where the games give no points (see useGamesWeek.js).
const number = (value) => Number(value || 0).toLocaleString('en-US')
const REASONS = { locked: 'Load $25 to unlock points', week: 'All points won this week', bonus: 'Free rewards limit reached' }

export function bannerStanding(data) {
  const week = data ? data.week : { tier: 'Bronze', won: 0, limit: 500 }
  if (!week) return { tier: '', won: '', limit: '', percent: 0, text: 'Free to play' }
  return {
    tier: week.tier, won: number(week.won), limit: week.limit ? number(week.limit) : '',
    percent: week.limit ? Math.min(100, Math.round((week.won / week.limit) * 100)) : 0,
    text: REASONS[week.reason] || 'Real bonus points available',
  }
}
