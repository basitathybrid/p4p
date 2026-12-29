import assert from 'node:assert/strict'
import test from 'node:test'
import { draftProblem, EMPTY_DRAFT, newRequestKey, reachText } from './masterMessage.js'

test('says how many players a message reaches', () => {
  assert.equal(reachText({ players: 0, phones: 0 }), 'Nobody is in this group right now.')
  assert.equal(reachText({ players: 1, phones: 0 }), '1 player will see it under the bell. None of them have phone notifications on.')
  assert.equal(reachText({ players: 1220, phones: 1 }), '1,220 players will see it under the bell. 1 of them also gets it on their phone.')
})

test('nothing is sent without words or without players', () => {
  const draft = { ...EMPTY_DRAFT, title: 'Hello', message: 'There' }
  assert.equal(draftProblem(draft, { players: 3 }), '')
  assert.notEqual(draftProblem({ ...draft, message: '  ' }, { players: 3 }), '')
  assert.notEqual(draftProblem(draft, { players: 0 }), '')
  assert.notEqual(draftProblem(draft, undefined), '')
})

test('every message has its own key', () => {
  assert.match(newRequestKey(), /^[\w-]{16,64}$/)
  assert.notEqual(newRequestKey(), newRequestKey())
})
