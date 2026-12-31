// "First 100 to comment get $5": the words, sums and form checks for a reward on a community post.
import { formatMoney, formatPoints } from './promos.js'

export const LIMITS = { amount: 100, spots: 1000, days: 30 }

export const offerText = ({ amount, spots }) => (spots === 1 ? `First to comment gets ${formatMoney(amount)}` : `First ${formatPoints(spots)} to comment get ${formatMoney(amount)}`)

// "3 days", "30 hours", "1 hour 30 minutes", rounded up. The same as timeLeft on the server.
export function timeLeft(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  const part = (number, name) => `${number} ${name}${number === 1 ? '' : 's'}`
  if (seconds >= 172800) return part(Math.ceil(seconds / 86400), 'day')
  if (seconds >= 86400) return part(Math.ceil(seconds / 3600), 'hour')
  if (minutes < 60) return part(minutes, 'minute')
  return part(Math.floor(minutes / 60), 'hour') + (minutes % 60 ? ` ${part(minutes % 60, 'minute')}` : '')
}

const spotsLeft = ({ spots, taken }) => {
  const left = Math.max(0, spots - taken)
  return `${formatPoints(left)} ${left === 1 ? 'spot' : 'spots'} left`
}

// What everyone reads on the post: { open, state, percent, mine: { text, tone } | null }.
export function rewardView(reward) {
  const open = reward.state === 'open'
  const all = reward.spots === 1 ? 'The spot is taken' : `All ${formatPoints(reward.spots)} spots are taken`
  let mine = null
  if (reward.mine?.takenBack) mine = { text: 'Our team took this reward back.', tone: 'off' }
  else if (reward.mine) mine = { text: `You're number ${formatPoints(reward.mine.place)}! You got ${formatMoney((reward.amount * reward.mine.points) / reward.points)} (${formatPoints(reward.mine.points)} points)`, tone: 'ok' }
  else if (open && reward.blocked) mine = { text: { locked: 'Load $25 in total to unlock rewards.', id: 'Verify your birthday to unlock rewards.' }[reward.blocked] || 'You got all your free rewards for now.', tone: 'off' }
  return {
    open, mine,
    state: open ? `${spotsLeft(reward)} · ends in ${timeLeft(reward.secondsLeft)}` : reward.state === 'full' ? all : 'This reward has ended',
    percent: Math.min(100, Math.round((reward.taken / reward.spots) * 1000) / 10),
  }
}

// ---------- Promos page ----------

export const draftNumbers = ({ amount, spots, days, hours, minutes, noLimit }) => ({ noLimit: Boolean(noLimit), amount: Number(amount), spots: Number(spots), days: Number(days) || 0, hours: Number(hours) || 0, minutes: Number(minutes) || 0 })
export const draftMinutes = ({ days, hours, minutes }) => (Number(days) || 0) * 1440 + (Number(hours) || 0) * 60 + (Number(minutes) || 0)

export function draftProblem({ body, ...draft }) {
  const { amount, spots } = draftNumbers(draft)
  const length = draftMinutes(draft)
  if (!(amount >= 1 && amount <= LIMITS.amount)) return `The reward must be from $1 to $${LIMITS.amount}.`
  if (!(spots >= 1 && spots <= LIMITS.spots)) return `The number of players must be from 1 to ${formatPoints(LIMITS.spots)}.`
  if (length < 1) return 'Write how long it runs: days, hours or minutes.'
  if (length > LIMITS.days * 1440) return `It can run for up to ${LIMITS.days} days.`
  return body.trim() ? '' : 'Write your post first.'
}

export function costText(draft, pointsPerDollar) {
  const { amount, spots } = draftNumbers(draft)
  return `Most it can cost: ${formatPoints(spots)} × ${formatPoints(amount * pointsPerDollar)} points = ${formatMoney(amount * spots)}.`
}

export function liveText(reward) {
  if (!reward) return 'Switched off. Hidden from players.'
  const taken = `${formatPoints(reward.taken)} of ${formatPoints(reward.spots)} spots taken`
  if (reward.state === 'open') return `Live now: ${taken}, ends in ${timeLeft(reward.secondsLeft)}`
  return `${reward.state === 'full' ? 'Finished' : reward.state === 'ended' ? 'Its time is over' : 'Switched off'}. ${taken}.`
}
