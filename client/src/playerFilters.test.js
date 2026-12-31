import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeFilterCount, depositDaysText, EMPTY_PLAYER_FILTERS, EMPTY_TRANSACTION_FILTERS, TRANSACTION_FILTER_FIELDS, playersWithStatus, statusChips, transactionTone,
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

test('the deposit total above All Transactions says which days it is for', () => {
  assert.equal(depositDaysText({ from: '2026-12-30', to: '2026-12-30', isToday: true }), 'today')
  assert.equal(depositDaysText({ from: '2026-12-15', to: '2026-12-15' }), 'on Dec 15, 2026')
  assert.equal(depositDaysText({ from: '2026-12-01', to: '2026-12-15' }), 'Dec 1 – Dec 15, 2026')
  assert.equal(depositDaysText({ from: '2026-12-15', to: null }), 'since Dec 15, 2026')
  assert.equal(depositDaysText({ from: null, to: '2026-12-15' }), 'up to Dec 15, 2026')
})

test('disabled accounts are only in their own list', () => {
  const list = [{ status: 'approved' }, { status: 'approved', disabled: true }, { status: 'pending_review' }]
  assert.deepEqual(statusChips(list).map((chip) => `${chip.label} ${chip.count}`), ['All 2', 'Pending 1', 'Approved 1', 'Rejected 0', 'Disabled 1'])
  assert.deepEqual(playersWithStatus(list, 'disabled'), [list[1]])
  assert.equal(statusChips(list.slice(0, 1)).some((chip) => chip.value === 'disabled'), false)
})
