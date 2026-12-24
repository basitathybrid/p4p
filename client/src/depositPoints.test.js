import test from 'node:test'
import assert from 'node:assert/strict'
import { tierPointsText, depositPointsText, draftProblem, fromDraft, pointsWorth, toDraft } from './depositPoints.js'

const settings = { enabled: true, perDollar: { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 }, minDeposit: 100 }

test('what the player reads', () => {
  assert.equal(depositPointsText({ ...settings, tier: 'Gold', pointsPerDollar: 100 }), "You're Gold: $100 gives you 300 points ($3.00), and every dollar more adds 3.")
  assert.equal(tierPointsText(settings, 'Diamond'), '500 points on a $100 deposit')
  assert.equal(pointsWorth(1000, 2000), '1,000 points ($0.50)')
  assert.equal(pointsWorth(10, 2000), '10 points')
})

test('the settings form gives back what was saved, and says what is wrong', () => {
  const draft = toDraft(settings)
  assert.equal(draftProblem(draft), '')
  assert.deepEqual(fromDraft(draft), settings)
  assert.match(draftProblem({ ...draft, perDollar: { ...draft.perDollar, Silver: '' } }), /Silver/)
  assert.match(draftProblem({ ...draft, minDeposit: '0' }), /smallest deposit/)
})
