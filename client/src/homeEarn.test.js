import test from 'node:test'
import assert from 'node:assert/strict'
import { homeEarn } from './homeEarn.js'

const current = { amount: 12.5, tier: 'Silver', rateNow: 2, counting: true, limited: false, since: '2027-01-05', welcomeUntil: null }
const cashback = { enabled: true, due: 0, current }

test('the strip shows the rate of the player\'s tier and the cashback still to be loaded', () => {
  assert.deepEqual(homeEarn(cashback), { rate: '2%', balance: '$0.00', note: '' })
  assert.equal(homeEarn({ ...cashback, due: 1 }).balance, '$1.00', 'not the $12.50 earned, part of which is loaded already')
})

test('nothing when cashback is off, unless some is still on its way', () => {
  assert.equal(homeEarn(null), null)
  assert.equal(homeEarn({ enabled: false, due: 0, current: null }), null)
  assert.deepEqual(homeEarn({ enabled: false, due: 4, current: null }), { rate: '', balance: '$4.00', note: '' })
})

test('a later start and a reached limit are said', () => {
  assert.match(homeEarn({ ...cashback, current: { ...current, counting: false, startsOn: '2027-02-01' } }).note, /starts on February 1/)
  assert.match(homeEarn({ ...cashback, current: { ...current, limited: true, limit: 50, endsOn: '2027-02-04' } }).note, /limit of \$50/)
})
