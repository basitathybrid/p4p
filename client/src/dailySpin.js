// The Daily Spin wheel: sums and wording, shared by the player's pop-up and the supervisor page.
export const SLICE = 45
export const TURNS = 6

const number = (value) => Number(value || 0).toLocaleString('en-US')
export const pointsText = (points) => `${number(points)} ${Number(points) === 1 ? 'point' : 'points'}`
// Short enough for a slice: 2500 -> 2.5K.
export const sliceLabel = (points) => (points >= 1000 ? `${Math.floor(points / 100) / 10}K` : String(points))
export const topPrize = (prizes) => Math.max(...prizes.map((prize) => prize.points))

// How far to turn so that `slice` stops under the pointer at the top. `nudge` (-1 to 1) keeps it
// from always stopping in the middle, but well inside the slice.
export const stopAngle = (slice, nudge = 0) => TURNS * 360 - slice * SLICE + nudge * 15

// Each prize once, the smallest first, with its chance.
export function prizeList(prizes) {
  const chances = new Map()
  for (const { points, chance } of prizes) chances.set(points, (chances.get(points) || 0) + chance)
  return [...chances].map(([points, chance]) => ({ points, chance })).sort((a, b) => a.points - b.points)
}

// ---------- Supervisor settings (typed text) ----------

export const toDraft = ({ enabled, rules }) => ({
  enabled, dailyPoints: String(rules.dailyPoints), prizes: rules.prizes.map((prize) => ({ points: String(prize.points), chance: String(prize.chance) })),
})

export const fromDraft = (draft) => ({
  enabled: draft.enabled, dailyPoints: Number(draft.dailyPoints), prizes: draft.prizes.map((prize) => ({ points: Number(prize.points), chance: Number(prize.chance) })),
})

export const chanceTotal = (draft) => draft.prizes.reduce((sum, prize) => sum + Number(prize.chance), 0)

export function draftProblem(draft) {
  const { dailyPoints, prizes } = fromDraft(draft)
  if (!dailyPoints) return 'Enter how many points to give away a day.'
  if (prizes.some((prize) => !prize.points)) return 'Every prize needs at least 1 point.'
  if (prizes.some((prize) => !prize.chance)) return 'Every chance must be at least 1%.'
  const total = chanceTotal(draft)
  if (total !== 100) return `The chances must add up to 100%. Now they are ${total}%.`
  if (prizes.some((prize) => prize.points > dailyPoints)) return 'No prize can be bigger than the points a day.'
  return ''
}

// What an average spin gives, and about how many players that serves a day.
export function spinCost(draft) {
  const { dailyPoints, prizes } = fromDraft(draft)
  const average = prizes.reduce((sum, prize) => sum + prize.points * prize.chance, 0) / 100
  return { average: Math.round(average), players: Math.max(1, Math.floor(dailyPoints / average)) }
}
