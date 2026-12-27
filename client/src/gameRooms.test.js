import test from 'node:test'
import assert from 'node:assert/strict'
import { roomsToChoose } from './roomChoice.js'
import { cleanRoomCode, roomProblem, typedRoomCode } from './roomCode.js'

test('a game room ID is exactly 7 digits', () => {
  assert.equal(cleanRoomCode(' 6326749 '), '6326749')
  for (const wrong of ['', null, '632674', '63267490', '63a6749']) assert.equal(cleanRoomCode(wrong), '')
  assert.equal(typedRoomCode('63-26 7499x'), '6326749')
})

test('a form goes on only with a registered game room the player has chosen', () => {
  const nothing = { room: null, notFound: false, failed: false, chosen: false }
  const room = { name: 'Freeplay Kingz' }
  assert.match(roomProblem('', nothing), /Enter/)
  assert.match(roomProblem('632', nothing), /7 digits/)
  assert.match(roomProblem('6326749', nothing), /Checking/)
  assert.match(roomProblem('1111111', { ...nothing, notFound: true }), /could not find/)
  assert.match(roomProblem('6326749', { ...nothing, failed: true }), /try again/)
  assert.match(roomProblem('6326749', { ...nothing, room }), /Tap the name/)
  assert.equal(roomProblem('6326749', { ...nothing, room, chosen: true }), '')
})

test('the room used last is first, and rooms that turned the player down are left out', () => {
  const rooms = [
    { gameRoomId: 1, status: 'approved' }, { gameRoomId: 2, status: 'rejected' },
    { gameRoomId: 3, status: 'pending_review' }, { gameRoomId: 4, status: 'approved' },
  ]
  assert.deepEqual(roomsToChoose(rooms, 4).map((room) => room.gameRoomId), [4, 1, 3])
  assert.deepEqual(roomsToChoose(rooms, 2).map((room) => room.gameRoomId), [1, 3, 4])
})
