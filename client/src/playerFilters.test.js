import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeFilterCount, EMPTY_PLAYER_FILTERS, EMPTY_TRANSACTION_FILTERS, TRANSACTION_FILTER_FIELDS, transactionTone,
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
