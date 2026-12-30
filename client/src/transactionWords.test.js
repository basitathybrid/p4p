import test from 'node:test'
import assert from 'node:assert/strict'
import { transactionTone, transactionWord } from './transactionWords.js'

test('every spelling of a status or type is shown one way', () => {
  for (const status of ['COMPLETED', 'Completed', ' completed ', 'complete']) assert.equal(transactionWord(status), 'Completed')
  assert.equal(transactionWord('PENDING'), 'Pending')
  assert.equal(transactionWord('Reject'), 'Rejected')
  assert.equal(transactionWord('canceled'), 'Cancelled')
  assert.equal(transactionWord('in_progress'), 'In progress')
  assert.equal(transactionWord('send'), 'Send')
  assert.equal(transactionWord(null), '—')
})

test('the color follows the status, not its spelling', () => {
  assert.equal(transactionTone('COMPLETED'), 'green')
  for (const status of ['Reject', 'FAILED', 'Expired']) assert.equal(transactionTone(status), 'red')
  assert.equal(transactionTone('Pending'), 'orange')
})
