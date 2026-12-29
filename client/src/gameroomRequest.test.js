import test from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY_REQUEST, niceUsPhone, requestProblems, suggestedUsername } from './gameroomRequest.js'

const good = { ...EMPTY_REQUEST, ownerName: 'Ann', roomName: 'Lucky Room', roomCode: '1234567', phone: '(212) 555-0100', email: 'ann@example.test' }

test('the gameroom form says what is missing', () => {
  assert.deepEqual(requestProblems(good), {})
  assert.deepEqual(Object.keys(requestProblems(EMPTY_REQUEST)), ['ownerName', 'roomName', 'roomCode', 'phone', 'email'])
  assert.deepEqual(Object.keys(requestProblems({ ...good, roomCode: '123456', phone: '555' })), ['roomCode', 'phone'])
})

test('a username to start with always has a letter and at least 3 characters', () => {
  assert.equal(suggestedUsername({ roomName: "Lil Daddy's Room", roomCode: '1' }), 'lildaddysroom')
  for (const roomName of ['777', '★★', 'A']) assert.equal(suggestedUsername({ roomName, roomCode: '1234567' }), 'room1234567')
})

test('phone numbers are easy to read', () => {
  assert.equal(niceUsPhone('12125550100'), '(212) 555-0100')
  assert.equal(niceUsPhone('99'), '99')
})
