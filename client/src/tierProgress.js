import { easternMonth, monthName, nextMonthStart } from './cashback.js'

// Where a player stands this month: tiers come from the month's deposits and start again at
// Bronze on the 1st. Everyone is at least Bronze, so the first tier is never "to go".
export function tierProgress(usage, now = new Date()) {
  const month = easternMonth(now)
  const volume = Number(usage?.month_volume || 0)
  const tiers = (usage?.tier_thresholds || []).map((tier, index) => ({ name: tier.name, minimum: index === 0 ? 0 : Number(tier.minimum) }))
  const next = tiers.find((tier) => tier.minimum > volume) || null
  const reached = tiers.filter((tier) => tier.minimum <= volume).at(-1)
  const floor = reached?.minimum || 0
  return {
    volume,
    tiers,
    next,
    toGo: next ? Math.round((next.minimum - volume) * 100) / 100 : 0,
    percent: next ? Math.min(100, Math.max(0, ((volume - floor) / (next.minimum - floor)) * 100)) : 100,
    monthName: monthName(month),
    restartsOn: nextMonthStart(month),
  }
}
