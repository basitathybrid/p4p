// The master account's settings for the free points games (server/miniGames.js).
import config from './config.js'
import { staffToken } from './staffRole.js'

export const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond']
const MAX = 1000000

export async function requestFreeGames(what, options = {}) {
  const response = await fetch(config.REST_API.MiniGames[what], {
    cache: 'no-store', ...options, headers: { Authorization: `Bearer ${staffToken()}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const each = (value) => Object.fromEntries(TIERS.map((tier) => [tier, value(tier)]))
export const toDraft = ({ enabled, limits }) => ({ enabled, limits: each((tier) => String(limits[tier])) })
export const fromDraft = ({ enabled, limits }) => ({ enabled, limits: each((tier) => Number(limits[tier])) })

export function draftProblem({ limits }) {
  const empty = TIERS.find((tier) => limits[tier] === '')
  if (empty) return `Enter the points a week for ${empty}. 0 means none.`
  if (TIERS.some((tier) => Number(limits[tier]) > MAX)) return `The most is ${MAX.toLocaleString('en-US')} points a week.`
  return ''
}
