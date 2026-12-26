import test from 'node:test'
import assert from 'node:assert/strict'
import { SLICE, chanceTotal, draftProblem, fromDraft, prizeList, sliceLabel, spinCost, stopAngle, toDraft } from './dailySpin.js'

const settings = { enabled: false, rules: { dailyPoints: 1000, prizes: [5, 50, 10, 25, 15, 100, 20, 30].map((points, i) => ({ points, chance: [28, 4, 24, 8, 16, 2, 12, 6][i] })) } }

test('the wheel stops with the winning slice under the pointer', () => {
  for (let slice = 0; slice < 8; slice += 1) {
    for (const nudge of [-1, -0.4, 0, 1]) {
      // Where the middle of the slice ends up, measured from the top.
      const off = (((slice * SLICE + stopAngle(slice, nudge)) % 360) + 540) % 360 - 180
      assert.ok(Math.abs(off) < SLICE / 2 - 5, `slice ${slice} stops ${off} degrees off`)
    }
  }
})

test('the settings form keeps the values and says what is wrong', () => {
  const draft = toDraft(settings)
  assert.deepEqual(fromDraft(draft), { enabled: false, ...settings.rules })
  assert.equal(draftProblem(draft), '')
  assert.equal(chanceTotal(draft), 100)
  const change = (index, prize) => ({ ...draft, prizes: draft.prizes.map((old, i) => (i === index ? { ...old, ...prize } : old)) })
  assert.match(draftProblem(change(0, { chance: '30' })), /now they are 102%/i)
  assert.match(draftProblem(change(0, { chance: '' })), /at least 1%/)
  assert.match(draftProblem(change(0, { points: '' })), /at least 1 point/)
  assert.match(draftProblem({ ...draft, dailyPoints: '99' }), /bigger/)
  assert.match(draftProblem({ ...draft, dailyPoints: '' }), /how many points/)
  assert.deepEqual(spinCost(draft), { average: 16, players: 60 })
})

test('players read each prize once with its chance', () => {
  const list = prizeList([{ points: 10, chance: 60 }, { points: 5, chance: 30 }, { points: 10, chance: 10 }])
  assert.deepEqual(list, [{ points: 5, chance: 30 }, { points: 10, chance: 70 }])
  assert.deepEqual([5, 999, 1000, 2550].map(sliceLabel), ['5', '999', '1K', '2.5K'])
})
