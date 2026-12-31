import test from 'node:test'
import assert from 'node:assert/strict'
import { costText, draftProblem, liveText, offerText, rewardView, timeLeft } from './commentReward.js'

const reward = { amount: 5, points: 500, spots: 100, taken: 37, state: 'open', secondsLeft: 3 * 86400 - 10, mine: null }

test('what players read on the post', () => {
  assert.equal(offerText(reward), 'First 100 to comment get $5')
  assert.equal(offerText({ amount: 5, spots: 1 }), 'First to comment gets $5')
  assert.deepEqual(rewardView(reward), { open: true, mine: null, state: '63 spots left · ends in 3 days', percent: 37 })
  assert.equal(rewardView({ ...reward, taken: 99, secondsLeft: 3000 }).state, '1 spot left · ends in 50 minutes')
  assert.equal(rewardView({ ...reward, taken: 100, state: 'full' }).state, 'All 100 spots are taken')
  assert.equal(rewardView({ ...reward, state: 'stopped' }).state, 'This reward has ended')
  assert.equal(rewardView({ ...reward, mine: { place: 37, points: 500, takenBack: false } }).mine.text, "You're number 37! You got $5 (500 points)")
  assert.equal(rewardView({ ...reward, mine: { place: null, points: 500, takenBack: true } }).mine.tone, 'off')
  assert.equal(timeLeft(1), '1 minute')
  assert.equal(timeLeft(5400), '1 hour 30 minutes')
  assert.equal(timeLeft(7200), '2 hours')
})

test('the form on the Promos page', () => {
  const draft = { body: 'Hello', amount: '5', spots: '100', days: '3' }
  assert.equal(draftProblem(draft), '')
  assert.match(draftProblem({ ...draft, body: '  ' }), /Write your post/)
  assert.match(draftProblem({ ...draft, amount: '' }), /\$1 to \$100/)
  assert.match(draftProblem({ ...draft, spots: '1001' }), /1 to 1,000/)
  assert.match(draftProblem({ ...draft, days: '31' }), /up to 30 days/)
  assert.match(draftProblem({ ...draft, days: '30', minutes: '1' }), /up to 30 days/)
  assert.match(draftProblem({ ...draft, days: '' }), /how long it runs/)
  assert.equal(draftProblem({ ...draft, days: '', minutes: '30' }), '')
  assert.equal(draftProblem({ ...draft, days: '0', hours: '1', minutes: '30' }), '')
  assert.equal(costText(draft, 100), 'Most it can cost: 100 × 500 points = $500.')
  assert.equal(liveText(reward), 'Live now: 37 of 100 spots taken, ends in 3 days')
  assert.equal(liveText(null), 'Switched off. Hidden from players.')
})
