import test from 'node:test'
import assert from 'node:assert/strict'
import { SUGGESTIONS, matchingSuggestion } from './settingSuggestions.js'
import * as spin from './dailySpin.js'
import { draftProblem } from './promos.js'

test('every suggestion fills the form with settings that can be saved', () => {
  for (const { name, values } of SUGGESTIONS.spin) assert.equal(spin.draftProblem({ enabled: true, ...values }), '', name)
  for (const kind of ['first_players', 'happy_hour', 'login_bonus']) {
    for (const { name, values } of SUGGESTIONS[kind]) {
      assert.equal(draftProblem(kind, { enabled: true, fromHour: 20, toHour: 21, days: [1], lastDay: '', ...values }, '2026-12-28') || '', '', `${kind} ${name}`)
    }
  }
  for (const [kind, list] of Object.entries(SUGGESTIONS)) {
    assert.deepEqual(list.slice(0, 3).map((item) => item.name), ['Careful', 'Recommended', 'Generous'], kind)
  }
})

test('the dropdown names the suggestion in the form, until a number is changed', () => {
  const draft = { enabled: false, requireId: false, ...SUGGESTIONS.referrals[1].values }
  assert.equal(matchingSuggestion('referrals', draft), '1')
  assert.equal(matchingSuggestion('referrals', { ...draft, minDeposit: '60' }), '')
})
