import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeFilterCount, EMPTY_PLAYER_FILTERS, EMPTY_TRANSACTION_FILTERS, TRANSACTION_FILTER_FIELDS, playersWithStatus, statusChips, transactionTone,
} from './playerFilters.js'

test('the Filters button counts filters in use, not the search box', () => {
  assert.equal(activeFilterCount(EMPTY_PLAYER_FILTERS), 0)
  assert.equal(activeFilterCount({ ...EMPTY_PLAYER_FILTERS, search: 'Ann' }), 0)
  assert.equal(activeFilterCount({ ...EMPTY_PLAYER_FILTERS, tier: 'Gold', minVolume: '100', maxVolume: '500', maxCount: '0' }), 3)
  assert.equal(activeFilterCount({ ...EMPTY_TRANSACTION_FILTERS, search: 'x', type: 'send', dateTo: '2026-12-22' }, TRANSACTION_FILTER_FIELDS), 2)
})

test('each transaction status has its own colour', () => {
  assert.equal(transactionTone(' Completed '), 'green')
  assert.equal(transactionTone('Pending'), 'orange')
  for (const status of ['Failed', 'reject', 'Expired']) assert.equal(transactionTone(status), 'red')
  for (const status of ['Refunded', '', null]) assert.equal(transactionTone(status), 'grey')
})

test('the status buttons count every status, and Left only shows when somebody left', () => {
  const players = ['approved', 'approved', 'pending_review'].map((status) => ({ status }))
  const counts = (list, chosen) => statusChips(list, chosen).map((chip) => `${chip.label} ${chip.count}`)
  assert.deepEqual(counts(players), ['All 3', 'Pending 1', 'Approved 2', 'Rejected 0'])
  assert.deepEqual(counts([...players, { status: 'left' }], 'approved').at(-1), 'Left 1')
  assert.equal(statusChips(players, 'left').at(-1).value, 'left')
  assert.equal(playersWithStatus(players, 'approved').length, 2)
  assert.equal(playersWithStatus(players, '').length, 3)
})
