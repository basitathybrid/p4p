import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHomeStats, cashValue, depositWhen, pointsRate } from './homeStats.js'

const now = new Date('2026-12-22T17:00:00Z')
const summary = {
  points: 12400, pointsPerDollar: 1000,
  rewards: { total: 35, thisMonth: 10 },
  periodDeposits: { amount: 240, count: 6 },
  lastDeposit: { amount: 45, status: 'COMPLETED', at: '2026-12-22T09:14:00-05:00' },
}
const byKey = (stats) => Object.fromEntries(stats.map((stat) => [stat.key, stat]))

test('an active player sees real numbers and where each one leads', () => {
  const stats = byKey(buildHomeStats(summary, { now }))
  assert.deepEqual([stats.points.value, stats.points.note, stats.points.link.to], ['12,400', 'Worth $12 game credit', '/customer/game-credit'])
  assert.deepEqual([stats.rewards.value, stats.rewards.note], ['$12.40', '$35 claimed so far'])
  assert.deepEqual([stats.period.value, stats.period.note, stats.period.link.to], ['$240.00', '6 deposits', '/customer/transactions'])
  assert.deepEqual([stats.last.value, stats.last.note, stats.last.status], ['$45.00', 'Today, 9:14 AM', { text: 'Completed', tone: 'good' }])
})

test('the newest points balance wins, even when it is 0', () => {
  assert.equal(byKey(buildHomeStats(summary, { points: 0 })).points.value, '0')
})

test('a new player gets hints, not dead zeros', () => {
  const stats = byKey(buildHomeStats({ points: 0, pointsPerDollar: 1000, rewards: { total: 0, thisMonth: 0 }, periodDeposits: { amount: 0, count: 0 }, lastDeposit: null }))
  assert.deepEqual([stats.points.note, stats.points.link.to], ['Missions earn you points', '/customer/missions'])
  assert.deepEqual([stats.rewards.value, stats.rewards.note], ['$0.00', '1,000 Points = $1.00 in Rewards'])
  assert.deepEqual([stats.last.value, stats.last.status], ['None yet', null])
})

test('points are shown as money to the cent, never rounded up', () => {
  assert.deepEqual([cashValue(515, 100), cashValue(1999, 1000), cashValue(0, 100), cashValue(null, 100), cashValue(5, undefined)], ['$5.15', '$1.99', '$0.00', '—', '—'])
  assert.equal(pointsRate(100), '100 Points = $1.00 in Rewards')
})

test('nothing is claimed before the numbers arrive', () => {
  assert.deepEqual(buildHomeStats(null).map((stat) => stat.value), ['—', '—', '—', '—'])
})

test('no links or credit wording for features the room has switched off', () => {
  const stats = byKey(buildHomeStats(summary, { features: { game_credit: false, daily_missions: false } }))
  assert.deepEqual([stats.points.note, stats.points.link, stats.rewards.link], ['', null, null])
})

test('deposit days and statuses are plain words, in Eastern time', () => {
  assert.equal(depositWhen('2026-12-21T23:30:00-05:00', now), 'Yesterday, 11:30 PM')
  assert.equal(depositWhen('2026-12-05T20:30:00-05:00', now), 'Dec 5, 8:30 PM')
  assert.equal(depositWhen('2025-12-05T20:30:00-05:00', now), 'Dec 5, 2025, 8:30 PM')
  const tone = (status) => byKey(buildHomeStats({ ...summary, lastDeposit: { ...summary.lastDeposit, status } })).last.status.tone
  assert.deepEqual(['Pending', 'Failed', 'Refunded'].map(tone), ['waiting', 'bad', 'bad'])
})
