import { shortDate } from './tierWelcome.js'

// Where a player stands: tiers come from their deposits of the last 30 days. Everyone is at
// least Bronze, so the first tier is never "to go". Everything deposited during Diamond Welcome
// Month (welcome_volume) counts together, and can keep a tier above what the last 30 days alone
// would give; the server decides the tier, and says in tier_lasts_until how long it lasts.
export function tierProgress(usage) {
  const recentVolume = Number(usage?.recent_volume || 0)
  const inWelcome = Boolean(usage?.tier_welcome?.active)
  const volume = inWelcome ? Math.max(recentVolume, Number(usage?.welcome_volume || 0)) : recentVolume
  const tiers = (usage?.tier_thresholds || []).map((tier, index) => ({ name: tier.name, minimum: index === 0 ? 0 : Number(tier.minimum) }))
  const byName = tiers.findIndex((tier) => tier.name === usage?.original_reward_tier)
  const current = byName >= 0 ? byName : tiers.findLastIndex((tier) => tier.minimum <= volume)
  const next = tiers[current + 1] || null
  const minimum = tiers[current]?.minimum || 0
  // Below the tier's own amount: it was kept from Welcome Month.
  const kept = !inWelcome && minimum > volume
  const floor = kept ? 0 : minimum
  return {
    volume,
    tiers,
    next,
    kept,
    toGo: next ? Math.max(0, Math.round((next.minimum - volume) * 100) / 100) : 0,
    percent: next ? Math.min(100, Math.max(0, ((volume - floor) / (next.minimum - floor)) * 100)) : 100,
    lastsText: usage?.tier_lasts_until && tiers[current]
      ? `${tiers[current].name} is yours until ${shortDate(usage.tier_lasts_until)}. New deposits can keep it longer.`
      : 'Each deposit counts for 30 days.',
  }
}
