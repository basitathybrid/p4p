import assert from 'node:assert/strict'
import test from 'node:test'
import { isPlayerId, missingIds, shownPhone } from './memberApproval.js'

test('a player is ready with a Mobile ID and a 7-digit Player ID', () => {
  assert.deepEqual(['1234567', 1234567, '123456', '0000000', '12345678', 'abcdefg', null].map(isPlayerId), [true, true, false, false, false, false, false])
  assert.deepEqual(missingIds({ playerMobileId: ' Rosa 7 ', playerId: '1234567' }), [])
  assert.deepEqual(missingIds({ playerMobileId: ' ', playerId: '123' }), ['playerMobileId', 'playerId'])
})

test('phone numbers are easy to read', () => {
  assert.deepEqual(['12125550161', '2125550161', '447700900123', ''].map(shownPhone), ['(212) 555-0161', '(212) 555-0161', '+447700900123', ''])
})
