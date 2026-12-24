// Points on big deposits: the words and sums around them.
import { TIERS, formatCashback, formatDeposits } from './cashback.js'

export const formatPoints = (value) => Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })

// "300 points ($3.00)", or without the dollars when a point is worth too little to show.
export function pointsWorth(points, pointsPerDollar) {
  const dollars = points / pointsPerDollar
  return dollars >= 0.01 ? `${formatPoints(points)} points (${formatCashback(dollars)})` : `${formatPoints(points)} points`
}

// The line under the player's heading.
export function depositPointsText({ tier, perDollar, minDeposit, pointsPerDollar }) {
  const points = Math.round(perDollar[tier] * minDeposit)
  return `You're ${tier}: ${formatDeposits(minDeposit)} gives you ${pointsWorth(points, pointsPerDollar)}, and every dollar more adds ${formatPoints(perDollar[tier])}.`
}

// Under each tier on the Tiers page.
export const tierPointsText = ({ perDollar, minDeposit }, tier) => `${formatPoints(Math.round(perDollar[tier] * minDeposit))} points on a ${formatDeposits(minDeposit)} deposit`

// ---------- Settings form (everything typed is text) ----------

export const toDraft = (settings) => ({
  enabled: settings.enabled,
  perDollar: Object.fromEntries(TIERS.map((tier) => [tier, String(settings.perDollar[tier])])),
  minDeposit: String(settings.minDeposit),
})

export function draftProblem(draft) {
  for (const tier of TIERS) {
    if (!/^\d{1,4}(\.\d{1,2})?$/.test(draft.perDollar[tier]) || Number(draft.perDollar[tier]) > 1000) return `The ${tier} points must be a number from 0 to 1,000.`
  }
  if (!/^\d{1,6}$/.test(draft.minDeposit) || Number(draft.minDeposit) < 1 || Number(draft.minDeposit) > 100000) return 'The smallest deposit must be a whole dollar amount from $1 to $100,000.'
  return ''
}

export const fromDraft = (draft) => ({
  enabled: draft.enabled,
  perDollar: Object.fromEntries(TIERS.map((tier) => [tier, Number(draft.perDollar[tier])])),
  minDeposit: Number(draft.minDeposit),
})
