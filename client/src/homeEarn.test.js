import test from 'node:test'
import assert from 'node:assert/strict'
import { homeEarn } from './homeEarn.js'

const current = { amount: 12.5, tier: 'Silver', rateNow: 2, counting: true, limited: false, since: '2027-01-05', welcomeUntil: null }
const cashback = { enabled: true, earned: 0, current }

test('the strip shows the rate of the player\'s tier and all they earned', () => {
  assert.deepEqual(homeEarn(cashback), { rate: '2%', earned: '$0.00', note: '' })
  assert.equal(homeEarn({ ...cashback, earned: 31 }).earned, '$31.00', 'also from before the current 30 days')
})

test('nothing when cashback is off', () => {
  assert.equal(homeEarn(null), null)
  assert.equal(homeEarn({ enabled: false, earned: 4, current: null }), null)
})

test('a later start and a reached limit are said', () => {
  assert.match(homeEarn({ ...cashback, current: { ...current, counting: false, startsOn: '2027-02-01' } }).note, /starts on February 1/)
  assert.match(homeEarn({ ...cashback, current: { ...current, limited: true, limit: 50, endsOn: '2027-02-04' } }).note, /limit of \$50/)
})
