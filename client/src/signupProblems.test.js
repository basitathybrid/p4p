import test from 'node:test'
import assert from 'node:assert/strict'
import { describeEvent, messageFor, needsLogin, showPhone, textLink } from './signupProblems.js'

const room = { name: 'Room One', roomCode: '7000001' }
const person = (kind, reason, name = 'Avery Sample') => ({ name, events: [{ kind, reason, times: 2 }] })

test('an unfinished sign-up gets the sign-up link, a forgotten password the login', () => {
  const again = messageFor(person('unfinished', 'no_code'), room, 'https://x.test')
  assert.match(again, /^Hi Avery, this is Room One/)
  assert.match(again, /https:\/\/x\.test\/signup\?room=7000001/)
  for (const one of [person('reset', 'wrong_code'), person('refused', 'has_account')]) {
    assert.equal(needsLogin(one), true)
    assert.match(messageFor(one, room, 'https://x.test'), /x\.test\/login/)
  }
  assert.match(messageFor(person('refused', 'has_account_elsewhere'), room, 'https://x.test'), /another game room, and one number.*x\.test\/login/)
  assert.match(messageFor(person('unfinished', 'no_code', ''), room, 'https://x.test'), /^Hi, this is/)
})

test('every reason the server knows has its own words', () => {
  const known = { unfinished: ['no_code', 'locked'], refused: ['has_account', 'has_account_elsewhere', 'too_many_texts', 'text_failed'], reset: ['wrong_code', 'too_many_tries', 'no_email', 'email_failed', 'text_failed'] }
  const words = Object.entries(known).flatMap(([kind, reasons]) => reasons.map((reason) => describeEvent({ kind, reason, times: 1 })))
  assert.equal(new Set(words).size, words.length)
  assert.equal(words.some((line) => line.startsWith('Had a problem')), false)
  assert.match(describeEvent({ kind: 'refused', reason: 'has_account', times: 3 }), /3 times/)
  assert.match(describeEvent({ kind: 'new', reason: 'x' }), /Had a problem/)
})

test('phone and text link', () => {
  assert.equal(showPhone('15555550101'), '+1 (555) 555-0101')
  assert.equal(textLink('15555550101', 'a & b'), 'sms:+15555550101?&body=a%20%26%20b')
})
