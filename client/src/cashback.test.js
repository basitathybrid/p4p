import test from 'node:test'
import assert from 'node:assert/strict'
import { cashbackNote, depositStatus, draftProblem, fromDraft, rateText, shortDate, suggestStart, toDraft, waitingText } from './cashback.js'
import { tierProgress } from './tierProgress.js'
import { afterWelcomeText } from './tierWelcome.js'

const thresholds = [['Bronze', '300.00'], ['Silver', '2000.00'], ['Gold', '9000.00'], ['Diamond', '15000.00']].map(([name, minimum]) => ({ name, minimum }))

test('tier progress uses the last 30 days and never asks a new player to reach Bronze', () => {
  const start = tierProgress({ recent_volume: '0.00', lifetime_transaction_volume: '20000.00', original_reward_tier: 'Bronze', tier_thresholds: thresholds })
  assert.deepEqual([start.next.name, start.toGo, start.percent, start.lastsText], ['Silver', 2000, 0, 'Each deposit counts for 30 days.'])
  const silver = tierProgress({ recent_volume: '5500', original_reward_tier: 'Silver', tier_lasts_until: '2027-02-18', tier_thresholds: thresholds })
  assert.deepEqual([silver.next.name, silver.toGo, silver.percent, silver.kept], ['Gold', 3500, 50, false])
  assert.equal(silver.lastsText, 'Silver is yours until Feb 18. New deposits can keep it longer.')
  const top = tierProgress({ recent_volume: 15000, original_reward_tier: 'Diamond', tier_thresholds: thresholds })
  assert.deepEqual([top.next, top.percent], [null, 100])
  assert.equal(tierProgress(null).next, null)
})

test('what the player reads', () => {
  const current = { tier: 'Silver', counting: true, limited: false, rateNow: 2, limit: null, startsOn: null, amount: 0 }
  assert.equal(cashbackNote(current), "You're Silver, so you earn 2% on your next deposit.")
  assert.match(cashbackNote({ ...current, counting: false, startsOn: '2027-02-15' }), /starts on February 15/)
  assert.match(cashbackNote({ ...current, counting: false, amount: 30, startsOn: '2027-03-01' }), /^Paused for now.*March 1/)
  assert.match(cashbackNote({ ...current, limited: true, limit: 500 }), /limit of \$500 in 30 days/)
  assert.equal(waitingText(0), '')
  assert.equal(waitingText(30.1), '$30.10 is on its way to your game account.')
  const parts = [{ rate: 1, amount: 2000 }, { rate: 2, amount: 500 }]
  assert.equal(rateText({ parts }), '$2,000 at 1% + $500 at 2%')
  assert.equal(rateText({ parts: [parts[1]], limited: true }), '2%, up to the limit')
  assert.equal(depositStatus({ cashback: 5, due: 0 }).text, 'Loaded')
  assert.equal(depositStatus({ cashback: 5, due: 5 }).text, 'On its way')
  assert.equal(depositStatus({ cashback: 15, due: 5 }).text, '$5.00 on its way')
  assert.deepEqual([shortDate('2026-12-31', '2027-01-02'), shortDate('2027-01-01', '2027-01-02')], ['Dec 31, 2026', 'Jan 1'])
})

test('the settings form', () => {
  const settings = { enabled: false, rates: { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 }, monthlyLimit: null, startDate: null }
  const draft = { ...toDraft(settings, '2027-03-01'), enabled: true }
  const today = '2027-02-10'
  assert.equal(draftProblem(draft, { today }), '')
  assert.deepEqual(fromDraft(draft), { ...settings, enabled: true, startDate: '2027-03-01' })
  assert.match(draftProblem({ ...draft, rates: { ...draft.rates, Gold: '' } }, { today }), /Gold/)
  assert.match(draftProblem({ ...draft, rates: { ...draft.rates, Gold: '30' } }, { today }), /Gold/)
  assert.match(draftProblem({ ...draft, monthlyLimit: '0' }, { today }), /limit/)
  assert.match(draftProblem({ ...draft, startDate: '2027-02-09' }, { today }), /start day/)
  assert.equal(draftProblem({ ...draft, startDate: '2027-01-01' }, { today, running: true }), '')
  assert.equal(suggestStart({ welcome: { endsOn: '2027-01-31' }, today }), '2027-02-01')
  assert.equal(suggestStart({ welcome: null, today }), today)
})

test('after Welcome Month the tier it earned is kept for a while', () => {
  assert.equal(afterWelcomeText({ endsOn: '2027-01-31', tierUntil: '2027-03-01' }), "After Jan 31 you move to the tier you've earned, and keep it until Mar 1.")
  const usage = { recent_volume: '0.00', welcome_volume: '10000.00', original_reward_tier: 'Gold', tier_lasts_until: '2027-03-01', tier_thresholds: thresholds, tier_welcome: { active: false } }
  const kept = tierProgress(usage)
  assert.deepEqual([kept.kept, kept.volume, kept.next.name, kept.toGo, kept.percent], [true, 0, 'Diamond', 15000, 0])
  assert.match(kept.lastsText, /^Gold is yours until Mar 1/)
  // While it is on, everything since it began counts together.
  const during = tierProgress({ ...usage, recent_volume: 50, tier_welcome: { active: true } })
  assert.deepEqual([during.volume, during.next.name, during.toGo, during.kept], [10000, 'Diamond', 5000, false])
})
