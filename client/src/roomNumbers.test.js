import test from 'node:test'
import assert from 'node:assert/strict'
import { axisMoney, axisTicks, beforeText, changeText, hourSpan, labelPlaces, money, periodName, playedTime, pointTitle, rangeText, ringParts, share } from './roomNumbers.js'

test('money shows cents only where they say something', () => {
  assert.deepEqual([128450, 1284.5, 152.55, 0, 45210.4].map(money), ['$128,450', '$1,284.50', '$152.55', '$0', '$45,210'])
})

test('a change has a sign, and nothing when there was nothing before', () => {
  assert.deepEqual(changeText(37.6), { text: '+37.6%', tone: 'up' })
  assert.deepEqual(changeText(-4), { text: '−4%', tone: 'down' })
  assert.equal(changeText(0).tone, 'same')
  assert.equal(changeText(null), null)
})

test('the axis has round steps that reach the highest value', () => {
  assert.deepEqual(axisTicks(20000), [0, 4000, 8000, 12000, 16000, 20000])
  for (const highest of [0, 0.5, 3, 7, 99, 101, 1234, 8450, 128450]) {
    const ticks = axisTicks(highest)
    assert.ok(ticks.at(-1) >= highest && ticks.length <= 6 && ticks.length > 1, `${highest}: ${ticks}`)
  }
  assert.deepEqual([axisMoney(4000, 20000), axisMoney(0, 20000), axisMoney(500, 2000)], ['$4K', '$0', '$500'])
})

test('dates below the chart: the first, the last and some between', () => {
  assert.deepEqual(labelPlaces(3, 6), [0, 1, 2])
  const places = labelPlaces(30, 7)
  assert.deepEqual([places[0], places.at(-1), places.length], [0, 29, 7])
})

test('periods in words', () => {
  assert.equal(rangeText({ from: '2026-12-01', to: '2026-12-30' }), 'Dec 1 – Dec 30, 2026')
  assert.equal(rangeText({ from: '2026-12-20', to: '2027-01-05' }), 'Dec 20, 2026 – Jan 5, 2027')
  assert.deepEqual([beforeText({ key: 'today', days: 1 }), beforeText({ key: '30', days: 30 }), beforeText({ key: 'custom', days: 1 })], ['yesterday at this time', 'the 30 days before', 'the day before'])
  assert.equal(pointTitle('2026-12-30 23', 'hour'), '11 PM – 12 AM')
})

test('the ring goes round once, with every part in it', () => {
  const parts = ringParts([5, 15, 25, 55])
  assert.ok(Math.abs(parts[3][0] + parts[3][1] - 1) < 0.01)
  assert.deepEqual(ringParts([0, 4]), [[0, 0], [0, 1]])
  assert.equal(share(62, 1240), '5%')
  assert.equal(share(0, 0), '0%')
})

test('played time and the hours of the day', () => {
  assert.deepEqual([null, 0, 45, 59.4, 252, 3600, 7500, 360000, 4500000].map(playedTime), ['–', '0s', '45s', '59s', '4m 12s', '1h 00m', '2h 05m', '100h', '1,250h'])
  assert.deepEqual([0, 11, 23].map(hourSpan), ['12 AM – 1 AM', '11 AM – 12 PM', '11 PM – 12 AM'])
  assert.deepEqual([periodName({ key: 'today' }), periodName({ key: '7' })], ['Today', 'Last 7 Days'])
})
