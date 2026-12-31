import test from 'node:test'
import assert from 'node:assert/strict'
import { inRoom, pickRoom } from './staffRooms.js'

test('the room goes into the address', () => {
  assert.equal(inRoom('/a', 3), '/a?room=3')
  assert.equal(inRoom('/a?b=1', 'all'), '/a?b=1&room=all')
  assert.equal(inRoom('/a', null), '/a')
})

test('only a room of theirs is shown, otherwise their own', () => {
  const rooms = [{ id: 1 }, { id: 3 }]
  assert.deepEqual([pickRoom(rooms, '3', 1), pickRoom(rooms, 'all', 1), pickRoom(rooms, '8', 1), pickRoom(rooms, null, 1)], [3, 'all', 1, 1])
  assert.equal(pickRoom(rooms, 'all', 1, false), 1)
  assert.equal(pickRoom([{ id: 1 }], 'all', 1), 1)
})
