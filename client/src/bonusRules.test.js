import test from 'node:test'
import assert from 'node:assert/strict'
import { birthdayLimit, bonusForStaff, bonusNotice } from './bonusRules.js'

const bonus = (changes) => ({ resetsOn: '2027-01-15', unlocked: true, byHand: false, loaded: 60, needed: 25, tier: 'Bronze', limit: 25, used: 10, left: 15, ...changes })

test('a locked player reads how much to load', () => {
  assert.equal(bonusNotice(bonus({ unlocked: false, loaded: 0 }), 'home').title, 'Load $25 to unlock free rewards')
  const part = bonusNotice(bonus({ unlocked: false, loaded: 10 }), 'claims')
  assert.equal(part.title, 'Load $15 more to unlock claims')
  assert.deepEqual([part.count, part.percent], ['$10 of $25', 40])
})

test('a Bronze player reads what is left, others nothing', () => {
  assert.equal(bonusNotice(bonus()).title, '$15 of free rewards left')
  assert.equal(bonusNotice(bonus()).text, 'Bronze limit. Starts again on Jan 15. Reach Silver for no limit.')
  assert.equal(bonusNotice(bonus({ used: 25, left: 0 })).text, 'Starts again on Jan 15, or reach Silver for no limit.')
  assert.equal(bonusNotice(bonus(), 'home'), null)
  assert.equal(bonusNotice(bonus({ used: 25, left: 0 }), 'home').tone, 'full')
  assert.equal(bonusNotice(bonus({ used: 25, left: 0 }), 'claims'), null)
  assert.equal(bonusNotice(bonus({ tier: 'Gold', limit: null, left: null })), null)
  assert.equal(bonusNotice(null), null)
})

test('staff read why, and what they can still give', () => {
  assert.match(bonusForStaff(bonus({ unlocked: false, loaded: 10 })).text, /Loaded \$10 of the \$25/)
  assert.equal(bonusForStaff(bonus({ byHand: true, unlockedBy: 'Sam' })).title, 'Unlocked by Sam')
  assert.deepEqual(birthdayLimit(bonus()), { stop: false, text: 'Bronze: up to $15' })
  assert.equal(birthdayLimit(bonus({ left: 0 })).stop, true)
  assert.equal(birthdayLimit(bonus({ unlocked: false, loaded: 0 })).stop, true)
  assert.equal(birthdayLimit(bonus({ limit: null, left: null })), null)
})
