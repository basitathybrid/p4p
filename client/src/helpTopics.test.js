import test from 'node:test'
import assert from 'node:assert/strict'
import { helpTopics } from './helpTopics.js'

const steps = [{ tier: 'Bronze', rate: 1, minimum: 0 }, { tier: 'Silver', rate: 2, minimum: 500 }, { tier: 'Gold', rate: 3, minimum: 1000 }, { tier: 'Diamond', rate: 5, minimum: 2000 }]
const topic = (id, ...args) => helpTopics(...args).find((item) => item.id === id)
const words = (item) => [item.short, ...item.steps].join(' ')

test('all nine topics show, without the ones whose feature is off', () => {
  assert.equal(helpTopics().length, 9)
  assert.deepEqual(helpTopics({}, (key) => key !== 'cashback' && key !== 'daily_spin').map((item) => item.id), ['join', 'account', 'switch', 'deposits', 'points', 'claim', 'tiers'])
  assert.doesNotMatch(words(topic('points', {}, (key) => key !== 'referrals')), /Invite/)
})

test("the texts use the game room's own settings", () => {
  const facts = { claimDay: 1, smallest: 5, pointsPerDollar: 100, steps, days: 30 }
  assert.match(words(topic('claim', facts)), /from Monday 5 AM to Tuesday 5 AM.*smallest claim is \$5/)
  assert.match(words(topic('claim', { claimDay: null })), /any day/)
  assert.match(words(topic('cashback', facts)), /1% to 5%.*Bronze 1%, Silver 2%, Gold 3%, Diamond 5%.*100 points are worth \$1/)
  assert.match(words(topic('tiers', facts)), /Silver from \$500, Gold from \$1,000, Diamond from \$2,000.*30 days/)
})

test('what is not known is left out, and nothing reads as undefined', () => {
  for (const item of helpTopics()) assert.doesNotMatch(words(item), /undefined|NaN|null|\$0/)
  assert.doesNotMatch(words(topic('claim')), /AM/)
})
