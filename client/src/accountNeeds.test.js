import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { ACCOUNT_NEEDS, needLabels, REQUEST_CARDS } from './accountNeeds.js'

const server = createRequire(import.meta.url)('../../server/accountNeeds.js')

test('the app and the server know the same forms and ticks', () => {
  assert.deepEqual(ACCOUNT_NEEDS.map((need) => need.id), Object.keys(server.NEEDS))
  assert.deepEqual(Object.keys(REQUEST_CARDS), Object.keys(server.CARDS))
  for (const card of Object.values(REQUEST_CARDS)) assert.ok(ACCOUNT_NEEDS.some((need) => need.id === card.ticked))
})

test('the staff read the ticks in the order of the form', () => {
  assert.deepEqual(needLabels(['other', 'lost_id', 'nope']), ['Lost Mobile ID', 'Something else'])
  assert.deepEqual(needLabels(), [])
})
