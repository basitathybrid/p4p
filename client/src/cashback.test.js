import test from 'node:test'
import assert from 'node:assert/strict'
import { cashbackNote, cashbackPoints, depositStatus, draftProblem, fromDraft, rateText, shortDate, toDraft } from './cashback.js'
import { tierGuide, tierProgress } from './tierProgress.js'
import { afterWelcomeText } from './tierWelcome.js'

const thresholds = [['Bronze', '300.00'], ['Silver', '2000.00'], ['Gold', '9000.00'], ['Diamond', '15000.00']].map(([name, minimum]) => ({ name, minimum }))

test('tier progress uses the current 30 days and never asks a new player to reach Bronze', () => {
  const start = tierProgress({ period_volume: '0.00', lifetime_transaction_volume: '20000.00', original_reward_tier: 'Bronze', tier_thresholds: thresholds })
  assert.deepEqual([start.next.name, start.toGo, start.percent, start.periodText], ['Silver', 2000, 0, 'Your 30 days start with your next deposit.'])
  const silver = tierProgress({ period_volume: '5500', period_renew: '500', original_reward_tier: 'Silver', period_ends: '2027-02-18', tier_thresholds: thresholds })
  assert.deepEqual([silver.next.name, silver.toGo, silver.percent], ['Gold', 3500, 50])
  assert.equal(silver.periodText, 'You keep Silver until Feb 18. Deposit $1,500 more by then to stay Silver.')
  const renewed = tierProgress({ period_volume: '0', period_renew: '0', original_reward_tier: 'Gold', period_ends: '2027-02-18', tier_thresholds: thresholds })
  assert.deepEqual([renewed.next.name, renewed.toGo, renewed.percent, renewed.keep], ['Diamond', 15000, 0, 9000])
  assert.match(tierProgress({ period_volume: 9000, period_renew: 9000, original_reward_tier: 'Gold', period_ends: '2027-02-18', tier_thresholds: thresholds }).periodText, /until Feb 18, and you have already earned it/)
  const top = tierProgress({ period_volume: 15000, original_reward_tier: 'Diamond', tier_thresholds: thresholds })
  assert.deepEqual([top.next, top.percent], [null, 100])
  assert.equal(tierProgress(null).next, null)
})

test('what the player reads', () => {
  const current = { tier: 'Silver', counting: true, limited: false, rateNow: 2, limit: null, startsOn: null, amount: 0 }
  assert.equal(cashbackNote(current), "You're Silver, so you earn 2% on your next deposit.")
  assert.equal(cashbackNote({ ...current, tier: 'Diamond', rateNow: 5, welcomeUntil: '2027-01-31' }), 'Welcome Month: every deposit earns 5% until January 31.')
  assert.match(cashbackNote({ ...current, counting: false, startsOn: '2027-02-15' }), /starts on February 15/)
  assert.match(cashbackNote({ ...current, limited: true, limit: 500, endsOn: '2027-02-18' }), /limit of \$500 for now\. You earn again after February 18/)
  assert.deepEqual([cashbackPoints(1.05, 100), cashbackPoints(4.35, 100), cashbackPoints(0.01, 10)], [105, 435, 0])
  const parts = [{ rate: 1, amount: 2000 }, { rate: 2, amount: 500 }]
  assert.equal(rateText({ parts }), '$2,000 at 1% + $500 at 2%')
  assert.equal(rateText({ parts: [parts[1]], limited: true }), '2%, up to the limit')
  assert.equal(depositStatus({ cashback: 5, due: 0 }, 100), 'Loaded into your game')
  assert.equal(depositStatus({ cashback: 0.01, due: 0.01 }, 100), '+1 point')
  assert.equal(depositStatus({ cashback: 15, due: 5 }, 100), '+500 points, the rest was loaded')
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
})

test('after Welcome Month the tier it earned is kept for a while', () => {
  assert.equal(afterWelcomeText({ endsOn: '2027-01-31', tierUntil: '2027-03-01' }), "After Jan 31 you move to the tier you've earned, and keep it until Mar 1.")
})

test('the Tiers page explains only what is true for this player', () => {
  const text = (usage, options) => tierGuide(usage, options).map((item) => `${item.title}: ${item.text}`).join('\n')
  const usage = { original_reward_tier: 'Silver', period_ends: '2027-02-18', tier_thresholds: thresholds, tier_welcome: { active: false } }
  const cashback = { counting: true, tier: 'Silver', rateNow: 2 }
  const on = text(usage, { cashback, loungeOn: true })
  assert.match(on, /You're Silver, so you get 2% back in points: \$2\.00 for every \$100/)
  assert.match(on, /Game Lounge/)
  assert.match(on, /You keep Silver until Feb 18\. Deposit \$2,000 more/)
  assert.match(on, /decides your next 30 days.*points, with the cashback in them, stay yours/)
  assert.doesNotMatch(on, /Points on/)
  // No cashback in this room: it is not mentioned.
  assert.doesNotMatch(text(usage), /cashback|Lounge/)
  assert.match(text({ original_reward_tier: 'Bronze' }), /start with your next deposit/)
  const during = text({ ...usage, tier_welcome: { active: true, endsOn: '2027-01-31', tierUntil: '2027-03-01' } }, { cashback: { ...cashback, tier: 'Diamond', rateNow: 5, welcomeUntil: '2027-01-31' } })
  assert.match(during, /During Welcome Month that is 5%: \$5\.00 for every \$100/)
  assert.match(text(usage, { cashback: { ...cashback, counting: false, startsOn: '2027-02-01' } }), /Cashback starts on Feb 1/)
  assert.match(during, /You are Diamond until Jan 31.*keep it until Mar 1/)
  const byHand = tierGuide({ ...usage, tier_override: 'Bronze' }, { cashback: { ...cashback, tier: 'Bronze', rateNow: 1 } })
  assert.deepEqual(byHand.map((item) => item.title), ['What your tier does', 'Your tier right now'])
})

test('another length shows everywhere, and the next one may differ', () => {
  const usage = { original_reward_tier: 'Silver', period_ends: '2027-02-18', period_days: 30, next_period_days: 60, tier_thresholds: thresholds }
  const text = tierGuide(usage).map((item) => item.text).join(' ')
  assert.match(text, /for 60 days from that day.*your next 60 days/)
  assert.equal(tierProgress({ period_days: 60 }).periodText, 'Your 60 days start with your next deposit.')
})
