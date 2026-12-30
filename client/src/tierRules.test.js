import test from 'node:test'
import assert from 'node:assert/strict'
import { staffTierRules, tierRules } from './tierRules.js'

const tiers = [{ name: 'Bronze', minimum: '0' }, { name: 'Silver', minimum: '500' }, { name: 'Gold', minimum: '1000' }, { name: 'Diamond', minimum: '2000' }]
const all = ({ rules, example }) => [...rules.flatMap((rule) => [rule.title, rule.text]), ...example].join('\n')

test('the rules use the room’s own amounts and days', () => {
  const text = all(tierRules({ days: 30, tiers }))
  assert.match(text, /Silver from \$500, Gold from \$1,000 and Diamond from \$2,000/)
  assert.match(text, /Gold on Jan 5: Gold through Feb 3/)
  assert.match(text, /Gold again, through Mar 5/)
  assert.match(text, /Silver, or Bronze if it is under \$500, from Feb 4/)
  assert.doesNotMatch(text, /ashback|undefined|NaN/)
  assert.match(all(tierRules({ days: 60, tiers })), /Gold through Mar 5/)
})

test('cashback is there only when it is on, and staff read about "a player"', () => {
  const text = all(tierRules({ days: 30, tiers, rates: { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 }, staff: true }))
  assert.match(text, /Bronze 1%, Silver 2%, Gold 3% and Diamond 5% back/)
  assert.doesNotMatch(text, /\byou\b|\byour\b/i)
  assert.deepEqual(tierRules({ tiers: [] }).rules, [])
})

test('staff read who may change it', () => {
  assert.match(staffTierRules('grandmaster')[0].text, /every game room/)
  assert.match(staffTierRules('master')[0].text, /this game room’s master/)
  assert.match(staffTierRules('supervisor')[0].text, /not change it/)
  assert.match(staffTierRules('master').find((rule) => rule.title === 'A tier set by hand').text, /up or down/)
  assert.equal(staffTierRules('basic').some((rule) => /Changing/.test(rule.title)), false)
})
