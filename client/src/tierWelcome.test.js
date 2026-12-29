import test from 'node:test'
import assert from 'node:assert/strict'
import { welcomeFor, shortDate, elapsedPercent, daysLeftLabel, countdownFor, timeUntil, setupSteps, endAfter, lengthBetween, welcomeName } from './tierWelcome.js'

test('welcome month shows only when active and no tier was set by hand', () => {
  const welcome = { active: true, earnedTier: 'Silver' }
  assert.equal(welcomeFor({ tier_welcome: welcome }), welcome)
  assert.equal(welcomeFor({ tier_welcome: welcome, tier_override: 'Bronze' }), null)
  assert.equal(welcomeFor({ tier_welcome: { active: false } }), null)
  assert.equal(welcomeFor(null), null)
})

test('dates and progress', () => {
  assert.equal(shortDate('2027-01-10'), 'Jan 10')
  const welcome = { startedAt: '2026-12-10T00:00:00Z', endsAt: '2027-01-11T00:00:00Z' }
  assert.equal(elapsedPercent(welcome, Date.parse('2026-12-10T00:00:00Z')), 0)
  assert.equal(elapsedPercent(welcome, Date.parse('2026-12-26T00:00:00Z')), 50)
  assert.equal(elapsedPercent(welcome, Date.parse('2027-02-01T00:00:00Z')), 100)
  assert.equal(daysLeftLabel({ daysLeft: 1 }), '1 day left')
  assert.equal(daysLeftLabel({ daysLeft: 31 }), '31 days left')
})

test('a planned month counts down until it starts', () => {
  const planned = { startsOn: '2027-01-01', endsOn: '2027-02-01', startsAt: '2027-01-01T05:00:00.000Z' }
  assert.equal(countdownFor({ tier_welcome: { active: false, planned } }), planned)
  assert.equal(countdownFor({ tier_welcome: { active: true, planned } }), null)
  assert.equal(countdownFor({ tier_welcome: { active: false } }), null)
  assert.equal(countdownFor(null), null)
  assert.deepEqual(timeUntil(planned.startsAt, Date.parse('2026-12-25T03:58:57Z')), { days: 7, hours: 1, minutes: 1, seconds: 3 })
  assert.deepEqual(timeUntil(planned.startsAt, Date.parse('2027-01-01T04:59:59.500Z')), { days: 0, hours: 0, minutes: 0, seconds: 1 })
  assert.equal(timeUntil(planned.startsAt, Date.parse(planned.startsAt)), null)
  assert.equal(timeUntil('', 0), null)
})

test('the setup list ticks off what is done', () => {
  const left = (input) => setupSteps(input).filter((step) => !step.done).map((step) => step.key)
  assert.deepEqual(left({ hasPhoto: '', birthday: { status: 'none' } }), ['photo', 'birthday'])
  assert.deepEqual(left({ hasPhoto: 'x', birthday: { status: 'rejected' } }), ['birthday'])
  assert.deepEqual(left({ hasPhoto: 'x', birthday: { status: 'pending' } }), [])
  assert.equal(setupSteps({ hasPhoto: 'x', birthday: null }).length, 2, 'no birthday step when it is off')
})

test('a free tier lasts days or months', () => {
  assert.deepEqual([endAfter('2027-01-01', 1, 'days'), endAfter('2027-01-01', 7, 'days'), endAfter('2027-01-01', 1, 'months'), endAfter('2027-01-31', 1, 'months'), endAfter('2026-12-15', 3, 'months')],
    ['2027-01-01', '2027-01-07', '2027-02-01', '2027-02-28', '2027-03-15'])
  assert.deepEqual(lengthBetween('2027-01-01', '2027-02-01'), { amount: 1, unit: 'months' })
  assert.deepEqual(lengthBetween('2027-01-01', '2027-01-07'), { amount: 7, unit: 'days' })
  assert.deepEqual([welcomeName({}), welcomeName({ name: 'Silver Days' })], ['Welcome Month', 'Silver Days'])
})
