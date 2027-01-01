import test from 'node:test'
import assert from 'node:assert/strict'
import { findDoubles, mayAddRoom } from './doubleAccounts.js'

const players = [
  { phone: '12025550101', name: 'Ann One', rooms: [{ name: 'Room A', mobileId: 'ann-7', playerId: '1234567' }, { name: 'Room B', mobileId: '', playerId: '' }] },
  { phone: '12025550102', name: 'Ben Two', rooms: [{ name: 'Room A', mobileId: 'x', playerId: '' }, { name: 'Room C', mobileId: '', playerId: '' }] },
]
const names = (text) => findDoubles(players, text).map((player) => player.name)

test('double accounts are found by name, room, ID and phone', () => {
  assert.equal(names('').length, 2)
  assert.deepEqual(names('ann'), ['Ann One'])
  assert.deepEqual(names('room c'), ['Ben Two'])
  assert.deepEqual(names('1234567'), ['Ann One'])
  assert.deepEqual(names('(202) 555-0102'), ['Ben Two'])
  assert.deepEqual(names('nobody'), [])
})

test('only a player without a game room can add one', () => {
  assert.equal(mayAddRoom([]), true)
  assert.equal(mayAddRoom([{ status: 'rejected' }]), true)
  assert.equal(mayAddRoom([{ status: 'approved' }]), false)
  assert.equal(mayAddRoom([{ status: 'rejected' }, { status: 'pending_review' }]), false)
})
