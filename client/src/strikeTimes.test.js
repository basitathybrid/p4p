import assert from 'node:assert/strict'
import test from 'node:test'
import { long, strikeWarning } from './strikeTimes.js'

test('The countdown shows the request closest to a strike, from 7 to 10 minutes', () => {
  const now = 10_000_000
  const waited = (kind, seconds) => ({ kind, since: now - seconds * 1000 })
  assert.equal(strikeWarning([], 600, now), null)
  assert.equal(strikeWarning([waited('credit', 419), waited('help', 600), waited('later', 500)], 600, now), null)
  const warning = strikeWarning([waited('credit', 420), waited('signup', 590), waited('help', 100), waited('account', 500)], 600, now)
  assert.deepEqual([warning.item.kind, warning.secondsLeft, warning.others], ['signup', 10, 2])
})

test('Times are short and easy to read', () => {
  assert.deepEqual([45, 61, 600, 725, 5520].map(long), ['45 sec', '1 min 1 sec', '10 min', '12 min', '1 h 32 min'])
})
