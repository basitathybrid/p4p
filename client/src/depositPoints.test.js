import test from 'node:test'
import assert from 'node:assert/strict'
import { tierPointsText, depositPointsText, draftProblem, fromDraft, pointsWorth, toDraft } from './depositPoints.js'

const settings = { enabled: true, points: { Bronze: 100, Silver: 200, Gold: 300, Diamond: 500 }, minDeposit: 100 }

test('what the player reads', () => {
  assert.equal(depositPointsText({ ...settings, tier: 'Gold', pointsPerDollar: 100 }), "You're Gold: every deposit of $100 or more gives you 300 points ($3.00). A bigger deposit gives the same points.")
  assert.equal(tierPointsText(settings, 'Diamond'), '500 points on a $100+ deposit')
  assert.equal(pointsWorth(1000, 2000), '1,000 points ($0.50)')
  assert.equal(pointsWorth(10, 2000), '10 points')
})

test('the settings form gives back what was saved, and says what is wrong', () => {
  const draft = toDraft(settings)
  assert.equal(draftProblem(draft), '')
  assert.deepEqual(fromDraft(draft), settings)
  assert.match(draftProblem({ ...draft, points: { ...draft.points, Silver: '' } }), /Silver/)
  assert.match(draftProblem({ ...draft, minDeposit: '0' }), /smallest deposit/)
})
