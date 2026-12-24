// Points on big deposits: the words and sums around them.
import { TIERS, formatCashback, formatDeposits } from './cashback.js'

export const formatPoints = (value) => Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })

// "300 points ($3.00)", or without the dollars when a point is worth too little to show.
export function pointsWorth(points, pointsPerDollar) {
  const dollars = points / pointsPerDollar
  return dollars >= 0.01 ? `${formatPoints(points)} points (${formatCashback(dollars)})` : `${formatPoints(points)} points`
}

// The line under the player's heading.
export function depositPointsText({ tier, points, minDeposit, pointsPerDollar }) {
  return `You're ${tier}: every deposit of ${formatDeposits(minDeposit)} or more gives you ${pointsWorth(points[tier], pointsPerDollar)}. A bigger deposit gives the same points.`
}

// Under each tier on the Tiers page.
export const tierPointsText = ({ points, minDeposit }, tier) => `${formatPoints(points[tier])} points on a ${formatDeposits(minDeposit)}+ deposit`

// ---------- Settings form (everything typed is text) ----------

export const toDraft = (settings) => ({
  enabled: settings.enabled,
  points: Object.fromEntries(TIERS.map((tier) => [tier, String(settings.points[tier])])),
  minDeposit: String(settings.minDeposit),
})

export function draftProblem(draft) {
  for (const tier of TIERS) {
    if (!/^\d{1,6}$/.test(draft.points[tier]) || Number(draft.points[tier]) > 100000) return `The ${tier} points must be a whole number from 0 to 100,000.`
  }
  if (!/^\d{1,6}$/.test(draft.minDeposit) || Number(draft.minDeposit) < 1 || Number(draft.minDeposit) > 100000) return 'The smallest deposit must be a whole dollar amount from $1 to $100,000.'
  return ''
}

export const fromDraft = (draft) => ({
  enabled: draft.enabled,
  points: Object.fromEntries(TIERS.map((tier) => [tier, Number(draft.points[tier])])),
  minDeposit: Number(draft.minDeposit),
})
