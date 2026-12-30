import test from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY_REQUEST, niceUsPhone, requestProblems } from './gameroomRequest.js'

const good = { ...EMPTY_REQUEST, ownerName: 'Ann', username: 'ann.lucky', distributor: 'Sam, 212 555 0111', promoLink: 'facebook.com/lucky', roomName: 'Lucky Room', roomCode: '1234567', phone: '(212) 555-0100', email: 'ann@example.test' }

test('the gameroom form says what is missing', () => {
  assert.deepEqual(requestProblems(good, true), {})
  assert.deepEqual(Object.keys(requestProblems(EMPTY_REQUEST)), ['roomName', 'roomCode', 'ownerName', 'username', 'phone', 'email', 'distributor', 'promoLink', 'proof'])
  assert.deepEqual(Object.keys(requestProblems({ ...good, roomCode: '123456', phone: '555' }, true)), ['roomCode', 'phone'])
  for (const username of ['ab', '12345', 'two words']) assert.ok(requestProblems({ ...good, username }, true).username, username)
  for (const promoLink of ['lucky', 'javascript:alert(1)', 'my page.com', 'ftp://a.com']) assert.ok(requestProblems({ ...good, promoLink }, true).promoLink, promoLink)
  for (const promoLink of ['https://www.facebook.com/x?id=1', 'Lucky.com']) assert.equal(requestProblems({ ...good, promoLink }, true).promoLink, undefined)
})

test('phone numbers are easy to read', () => {
  assert.equal(niceUsPhone('12125550100'), '(212)\u00a0555-0100')
  assert.equal(niceUsPhone('99'), '99')
})
