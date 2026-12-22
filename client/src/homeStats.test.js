import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHomeStats, depositWhen } from './homeStats.js'

const now = new Date('2026-12-22T17:00:00Z')
const summary = {
  points: 12400, pointsPerDollar: 1000,
  rewards: { total: 35, thisMonth: 10 },
  depositsThisMonth: { amount: 240, count: 6 },
  lastDeposit: { amount: 45, status: 'COMPLETED', at: '2026-12-22T09:14:00-05:00' },
}
const byKey = (stats) => Object.fromEntries(stats.map((stat) => [stat.key, stat]))

test('an active player sees real numbers and where each one leads', () => {
  const stats = byKey(buildHomeStats(summary, { now }))
  assert.deepEqual([stats.points.value, stats.points.note, stats.points.link.to], ['12,400', 'Worth $12 game credit', '/customer/game-credit'])
  assert.deepEqual([stats.rewards.value, stats.rewards.note], ['$35', '$10 this month'])
  assert.deepEqual([stats.month.value, stats.month.note, stats.month.link.to], ['$240.00', '6 deposits', '/customer/transactions'])
  assert.deepEqual([stats.last.value, stats.last.note, stats.last.status], ['$45.00', 'Today, 9:14 AM', { text: 'Completed', tone: 'good' }])
})

test('the newest points balance wins, even when it is 0', () => {
  assert.equal(byKey(buildHomeStats(summary, { points: 0 })).points.value, '0')
})

test('a new player gets hints, not dead zeros', () => {
  const stats = byKey(buildHomeStats({ points: 0, pointsPerDollar: 1000, rewards: { total: 0, thisMonth: 0 }, depositsThisMonth: { amount: 0, count: 0 }, lastDeposit: null }))
  assert.deepEqual([stats.points.note, stats.points.link.to], ['Missions earn you points', '/customer/missions'])
  assert.equal(stats.rewards.note, 'Swap points for game credit')
  assert.deepEqual([stats.last.value, stats.last.status], ['None yet', null])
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
