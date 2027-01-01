const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { periodOf, changeOf, trendOf, POINTS } = require('./roomAnalytics');

const NOW = '2026-12-30 15:20:00';

test('a period is compared with the same length just before', () => {
  const month = periodOf({}, NOW);
  assert.deepEqual([month.from, month.to, month.days], ['2026-12-01', '2026-12-30', 30]);
  // Still running: only the same part of the 30 days before.
  assert.deepEqual([month.beforeStart, month.beforeEnd], ['2026-11-01 00:00:00', '2026-11-30 15:20:00']);
  const today = periodOf({ range: 'today' }, NOW);
  assert.deepEqual([today.start, today.end, today.beforeStart, today.beforeEnd], ['2026-12-30 00:00:00', '2026-12-31 00:00:00', '2026-12-29 00:00:00', '2026-12-29 15:20:00']);
  const past = periodOf({ range: 'custom', from: '2026-12-10', to: '2026-12-12' }, NOW);
  assert.deepEqual([past.days, past.beforeStart, past.beforeEnd], [3, '2026-12-07 00:00:00', '2026-12-10 00:00:00']);
});

test('dates that cannot be used are refused', () => {
  for (const wrong of [{ range: '8' }, { range: 'toString' }, { range: 'custom' }, { range: 'custom', from: '2026-12-12', to: '2026-12-10' },
    { range: 'custom', from: '2026-12-12', to: '2026-12-31' }, { range: 'custom', from: '2026-02-30', to: '2026-03-02' }, { range: 'custom', from: '2025-01-01', to: '2026-12-01' }]) {
    assert.equal(periodOf(wrong, NOW), null, JSON.stringify(wrong));
  }
});

test('the change has no percent without an earlier number', () => {
  assert.deepEqual([changeOf(150, 100), changeOf(50, 100), changeOf(0, 100), changeOf(5, 0), changeOf(0, 0)], [50, -50, -100, null, null]);
});

test('the chart has a point for every hour, day or week, also the empty ones', () => {
  const hours = trendOf([{ at: '2026-12-30 09', amount: '20.10' }], periodOf({ range: 'today' }, NOW), NOW);
  assert.deepEqual([hours.unit, hours.points.length, hours.points[9].amount], ['hour', 16, 20.1]);
  const days = trendOf([{ at: '2026-12-24', amount: '5' }], periodOf({ range: '7' }, NOW), NOW);
  assert.deepEqual([days.unit, days.points.length, days.points[0]], ['day', 7, { at: '2026-12-24', amount: 5 }]);
  const weeks = trendOf([{ at: '2026-01-07', amount: '5' }, { at: '2026-01-08', amount: '6' }], periodOf({ range: 'custom', from: '2026-01-01', to: '2026-12-30' }, NOW), NOW);
  assert.deepEqual([weeks.unit, weeks.points.length, weeks.points[0].amount, weeks.points[1].amount], ['week', 52, 5, 6]);
});

test('every table that gives points is counted here too', () => {
  const summary = readFileSync(`${__dirname}/gameCredit.js`, 'utf8').split('async function getPointsSummary')[1].split('AS earned')[0];
  const tables = new Set([...summary.matchAll(/FROM (\w+)/g)].map((found) => found[1]));
  // Points moved from another game room (roomAssign.js) were given there, so they are not given again.
  for (const known of ['cashback_deposits', 'cashback_payments', 'game_credit_settings', 'moved_points']) tables.delete(known);
  assert.deepEqual([...tables].sort(), [...new Set(POINTS.map((point) => point.table))].sort());
});
