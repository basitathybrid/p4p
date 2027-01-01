import { formatMoney, formatPoints } from './promos.js'

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond']

// What "Assign game room" will do for the chosen room, from the player's rooms as the server sent them.
export function assignPlan(rooms, chosen, ids = {}) {
  const room = rooms.find((item) => item.id === chosen)
  if (!room) return null
  const elsewhere = rooms.filter((item) => item.id !== chosen && item.member)
  const approved = elsewhere.filter((item) => item.member === 'approved')
  const needsIds = room.member !== 'approved'
  const held = elsewhere.find((item) => item.held > 0)
  const points = approved.reduce((total, item) => total + item.points, 0)
  const worth = approved.reduce((total, item) => total + item.worth, 0)
  const tier = TIERS[Math.max(0, ...approved.map((item) => TIERS.indexOf(item.tier)))]
  const higher = TIERS.indexOf(tier) > Math.max(0, TIERS.indexOf(room.tier))
  const moving = [points > 0 && `${formatPoints(points)} ${points === 1 ? 'point' : 'points'} (${formatMoney(worth)})`, higher && `the ${tier} tier`].filter(Boolean)
  const toDo = needsIds || points > 0 || higher
  return {
    room, needsIds, held, toDo,
    ready: toDo && !held && !room.frozen && (!needsIds || Boolean(ids.mobileId?.trim() && /^\d{1,19}$/.test(ids.playerId || ''))),
    brings: moving.length ? `${moving.join(' and ')} will move along.`.replace(/^the/, 'The') : '',
    // Another account can only go once this one is approved.
    others: needsIds ? [] : elsewhere,
    done: !needsIds && !elsewhere.length,
  }
}
