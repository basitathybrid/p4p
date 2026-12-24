import { easternMonth, monthName, nextMonthStart } from './cashback.js'

// Where a player stands this month: tiers come from the month's deposits and start again at
// Bronze on the 1st. Everyone is at least Bronze, so the first tier is never "to go".
// Deposits made during Diamond Welcome Month (welcome_volume) count together, whatever months
// it covers, and the tier they earned is kept for a while after it ends: `kept` is then
// { tier, until } while this month's deposits alone would give a lower tier.
export function tierProgress(usage, now = new Date()) {
  const month = easternMonth(now)
  const monthVolume = Number(usage?.month_volume || 0)
  const welcomeVolume = Number(usage?.welcome_volume || 0)
  const inWelcome = Boolean(usage?.tier_welcome?.active)
  const until = usage?.tier_welcome?.tierUntil || ''
  const volume = inWelcome ? Math.max(monthVolume, welcomeVolume) : monthVolume
  const tiers = (usage?.tier_thresholds || []).map((tier, index) => ({ name: tier.name, minimum: index === 0 ? 0 : Number(tier.minimum) }))
  const reachedBy = (amount) => tiers.findLastIndex((tier) => tier.minimum <= amount)
  const byDeposits = reachedBy(volume)
  const byWelcome = !inWelcome && until ? reachedBy(welcomeVolume) : -1
  const isKept = byWelcome > byDeposits
  const current = Math.max(byDeposits, byWelcome)
  const next = tiers[current + 1] || null
  const floor = isKept ? 0 : tiers[current]?.minimum || 0
  return {
    volume,
    tiers,
    next,
    toGo: next ? Math.round((next.minimum - volume) * 100) / 100 : 0,
    percent: next ? Math.min(100, Math.max(0, ((volume - floor) / (next.minimum - floor)) * 100)) : 100,
    monthName: monthName(month),
    restartsOn: nextMonthStart(month),
    kept: isKept ? { tier: tiers[byWelcome].name, until } : null,
  }
}
