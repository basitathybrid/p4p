import test from 'node:test'
import assert from 'node:assert/strict'
import { assignPlan } from './assignRoom.js'

const room = (id, more = {}) => ({ id, name: `Room ${id}`, frozen: false, member: 'approved', points: 0, held: 0, worth: 0, tier: 'Bronze', ...more })

test('a new room needs both IDs, and nothing can be deleted before the player is in it', () => {
  const rooms = [room(1, { points: 1250, worth: 12.5, tier: 'Gold' }), room(2, { member: null })]
  const plan = assignPlan(rooms, 2, { mobileId: ' ', playerId: '12' })
  assert.deepEqual([plan.needsIds, plan.ready, plan.others, plan.brings], [true, false, [], '1,250 points ($12.50) and the Gold tier will move along.'])
  assert.equal(assignPlan(rooms, 2, { mobileId: 'A', playerId: '12' }).ready, true)
  assert.equal(assignPlan(rooms, 9), null)
})

test('in both rooms: points move first, then only deleting is left, then nothing', () => {
  const before = assignPlan([room(1), room(2, { points: 1, worth: 0.01 })], 1)
  assert.deepEqual([before.toDo, before.ready, before.brings, before.others.length], [true, true, '1 point ($0.01) will move along.', 1])
  const after = assignPlan([room(1), room(2)], 1)
  assert.deepEqual([after.toDo, after.ready, after.others.length, after.done], [false, false, 1, false])
  assert.equal(assignPlan([room(1), room(2, { member: null })], 1).done, true)
})

test('a waiting claim stops it, a lower tier does not move, a waiting account brings nothing', () => {
  assert.equal(assignPlan([room(1), room(2, { points: 5, held: 500 })], 1).ready, false)
  assert.equal(assignPlan([room(1, { tier: 'Gold' }), room(2, { tier: 'Silver' })], 1).toDo, false)
  assert.equal(assignPlan([room(1), room(2, { member: 'pending_review', points: 5 })], 1).toDo, false)
})
