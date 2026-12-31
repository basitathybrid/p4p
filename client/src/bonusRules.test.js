import test from 'node:test'
import assert from 'node:assert/strict'
import { birthdayLimit, bonusForStaff, bonusNotice } from './bonusRules.js'

const bonus = (changes) => ({ resetsOn: '2027-01-15', enough: changes?.unlocked !== false, idCheck: null, unlocked: true, byHand: false, loaded: 60, needed: 25, tier: 'Bronze', limit: 25, used: 10, left: 15, ...changes })

test('a locked player reads how much to load', () => {
  assert.equal(bonusNotice(bonus({ unlocked: false, loaded: 0 }), 'home').strong, 'Load $25.')
  const part = bonusNotice(bonus({ unlocked: false, loaded: 10 }), 'claims')
  assert.deepEqual([part.title, part.strong, part.count, part.percent], ['Claims locked', 'Load $15 more.', '$10 of $25', 40])
})

test('a Bronze player reads what is left, others nothing', () => {
  assert.equal(bonusNotice(bonus()).title, '$15 of rewards left')
  const full = bonusNotice(bonus({ used: 25, left: 0 }), 'home')
  assert.deepEqual([full.title, full.text, full.strong, full.resets, full.count, full.percent], ['Bonus points maxed', 'Unlock more by becoming a', 'Silver Member.', 'Resets Jan 15', '$25 of $25 used', 100])
  assert.equal(bonusNotice(bonus({ resetsOn: null })).resets, 'Resets every 30 days')
  assert.equal(bonusNotice(bonus(), 'home'), null)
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

test('a new player who has loaded enough is shown the way to the ID check', () => {
  const held = bonus({ unlocked: false, enough: true, idCheck: 'needed' })
  assert.deepEqual([bonusNotice(held, 'home').title, bonusNotice(held, 'home').verify], ['One step left', true])
  assert.equal(bonusNotice({ ...held, idCheck: 'waiting' }).title, 'Checking your ID')
  assert.equal(bonusNotice({ ...held, idCheck: 'waiting' }).verify, undefined)
  assert.equal(bonusNotice(held, 'claims'), null) // claims need the $25 only
  assert.equal(bonusNotice({ ...held, enough: false, loaded: 10 }, 'home').next, 'Then verify birthday')
  assert.match(bonusForStaff(held).text, /verify their birthday/)
  assert.equal(birthdayLimit(held).stop, true)
})
