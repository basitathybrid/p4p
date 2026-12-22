import test from 'node:test'
import assert from 'node:assert/strict'
import { roomsToChoose } from './roomChoice.js'

test('the room used last is first, and rooms that turned the player down are left out', () => {
  const rooms = [
    { gameRoomId: 1, status: 'approved' }, { gameRoomId: 2, status: 'rejected' },
    { gameRoomId: 3, status: 'pending_review' }, { gameRoomId: 4, status: 'approved' },
  ]
  assert.deepEqual(roomsToChoose(rooms, 4).map((room) => room.gameRoomId), [4, 1, 3])
  assert.deepEqual(roomsToChoose(rooms, 2).map((room) => room.gameRoomId), [1, 3, 4])
})
