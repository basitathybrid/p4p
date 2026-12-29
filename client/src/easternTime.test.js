import test from 'node:test'
import assert from 'node:assert/strict'
import { easternMidnight } from './easternTime.js'

test('a day starts at midnight in US Eastern time, in winter and in summer', () => {
  assert.equal(easternMidnight('2027-01-15'), '2027-01-15T05:00:00.000Z')
  assert.equal(easternMidnight('2027-07-04'), '2027-07-04T04:00:00.000Z')
  assert.equal(easternMidnight('2027-03-14'), '2027-03-14T05:00:00.000Z') // the clocks go forward later that night
  assert.equal(easternMidnight('2027-11-07'), '2027-11-07T04:00:00.000Z')
  assert.equal(easternMidnight('nonsense'), null)
})
