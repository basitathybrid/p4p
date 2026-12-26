import test from 'node:test'
import assert from 'node:assert/strict'
import { TOKENS, fillReply, searchReplies, slashMatches, slashSearch, withReply } from './savedReplies.js'

const replies = [
  { id: 1, title: 'How to pay', shortcut: 'pay', body: 'Use PayFe' },
  { id: 2, title: 'Payment late', shortcut: 'paylate', body: 'We are checking' },
  { id: 3, title: 'Repay', shortcut: '', body: 'x' },
  { id: 4, title: 'Welcome', shortcut: 'hi', body: 'Hello and welcome' },
]
const ids = (list) => list.map((reply) => reply.id)

test('names are filled in', () => {
  const who = { playerName: ' Rosa  Lee ', myName: 'Damian', gameRoom: 'Freeplay Kingz' }
  assert.equal(fillReply('Hi {first name} ({Full Name}), {my name} from {game room}. {other}', who), 'Hi Rosa (Rosa  Lee), Damian from Freeplay Kingz. {other}')
  assert.equal(fillReply('Hi {first name}!', {}), 'Hi there!')
  assert.equal(fillReply('{first name}', { playerName: '$& Bo' }), '$&')
  assert.ok(TOKENS.every(({ token }) => fillReply(token, who) !== token))
})

test('finding a reply', () => {
  assert.deepEqual(ids(searchReplies(replies, '')), [1, 2, 3, 4])
  assert.deepEqual(ids(searchReplies(replies, 'pay')), [1, 2, 3])
  assert.deepEqual(ids(searchReplies(replies, '/hi')), [4])
  assert.deepEqual(ids(searchReplies(replies, 'checking late')), [2])
  assert.equal(slashSearch('/Pay'), 'pay')
  assert.equal(slashSearch('/'), '')
  for (const text of ['', 'pay', ' /pay', '/pay now', 'and/or']) assert.equal(slashSearch(text), null)
  assert.deepEqual(ids(slashMatches(replies, 'pay')), [1, 2, 3])
  assert.deepEqual(ids(slashMatches(replies, 'nothing')), [])
})

test('putting it in the message box', () => {
  assert.equal(withReply('', 'Hello'), 'Hello')
  assert.equal(withReply('/hi', 'Hello'), 'Hello')
  assert.equal(withReply('One moment. ', 'Hello'), 'One moment.\nHello')
})
