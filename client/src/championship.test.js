import test from 'node:test'
import assert from 'node:assert/strict'
import { contestDays, contestLine, contestProblem, countdown, neededText, officialRules, qualifiedPoints, referralLabel } from './championship.js'

const rules = { start: '2027-01-01', end: '2027-01-30', loginDays: 5, minReferrals: 20 }
const times = { startsAt: '2027-01-01T00:00:00-05:00', endsAt: '2027-01-31T00:00:00-05:00' }
const at = (iso) => Date.parse(iso)

test('the clock counts to the start, then to the end', () => {
  assert.deepEqual(countdown(times, at('2026-12-29T22:00:00-05:00')), { label: 'Starts In', parts: [[2, 'Days'], [2, 'Hrs']] })
  assert.deepEqual(countdown(times, at('2027-01-07T10:00:00-05:00')), { label: 'Ends In', parts: [[23, 'Days'], [14, 'Hrs']] })
  assert.deepEqual(countdown(times, at('2027-01-30T22:29:30-05:00')), { label: 'Ends In', parts: [[1, 'Hr'], [31, 'Min']] })
  assert.equal(countdown(times, at(times.endsAt)), null)
})

test('one line for the cards', () => {
  assert.equal(contestLine({ ...times, state: 'on' }, at('2027-01-07T10:00:00-05:00')), 'Ends In 23 Days 14 Hrs')
  assert.match(contestLine({ ...times, state: 'over' }), /^Ended/)
  assert.equal(contestLine({ ...times, state: 'over', winner: { name: 'Mike J.' } }), 'The winner is Mike J.')
  assert.equal(neededText(12, rules), '12 of 20 needed to win')
  assert.match(neededText(20, rules), /You have the 20/)
})

test('the official rules follow the settings, and the page says the same', () => {
  assert.equal(contestDays(rules), 30)
  const text = JSON.stringify(officialRules(rules))
  for (const part of ['Freeplay Kingz 30 Day Referral Championship', 'January 1, 2027, at 12:00 AM through January 30, 2027, at 11:59 PM Eastern Time.', 'at least five separate days', 'at least 20 qualified referrals', '$599.00', 'OPOS Solutions LLC']) assert.ok(text.includes(part), part)
  assert.equal(officialRules(rules).sections.length, 11)
  assert.ok(JSON.stringify(officialRules({ ...rules, loginDays: 3 })).includes('at least three separate days'))
  assert.ok(qualifiedPoints(rules).includes('Active on 5 separate days'))
})

test("the staff's form", () => {
  const draft = { start: '2027-01-01', end: '2027-01-30', loginDays: '5', minReferrals: '20' }
  assert.equal(contestProblem(draft, '2026-12-29'), '')
  assert.match(contestProblem({ ...draft, end: '2026-12-01' }), /after the first/)
  assert.match(contestProblem({ ...draft, end: '2027-01-03' }), /shorter/)
  assert.match(contestProblem({ ...draft, minReferrals: '' }), /least/)
  assert.match(contestProblem(draft, '2027-02-01'), /already over/)
  assert.equal(referralLabel({ stage: 'active', days: 3 }, rules).label, '3 of 5 days')
})
