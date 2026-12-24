const test = require('node:test');
const assert = require('node:assert/strict');
const { getHomeSummary, monthStart } = require('./customerSummary');

test('the month starts at midnight Eastern, in winter and in summer', () => {
  assert.deepEqual(monthStart(new Date('2026-12-22T12:00:00Z')), { eastern: '2026-12-01 00:00:00', utc: '2026-12-01 05:00:00' });
  assert.deepEqual(monthStart(new Date('2026-07-10T12:00:00Z')), { eastern: '2026-07-01 00:00:00', utc: '2026-07-01 04:00:00' });
  // 2 AM UTC on Jan 1 is still December in New York.
  assert.equal(monthStart(new Date('2027-01-01T02:00:00Z')).eastern, '2026-12-01 00:00:00');
});

function fakeConn({ last = [] } = {}) {
  const queries = [];
  return {
    queries,
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('AS earned')) return [[{ earned: '5000', held: '1000', used: '500' }]];
      if (sql.includes('FROM game_credit_settings')) return [[{ points_per_dollar: 500 }]];
      if (sql.includes('FROM game_credit_options')) return [[]];
      if (sql.includes('birthday_freeplay_grants')) return [[{ total: '35.50', this_month: '10.00' }]];
      if (sql.includes('AS deposits')) return [[{ amount: '240.00', deposits: 6 }]];
      if (sql.includes('LIMIT 1')) return [last];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

test('the summary holds points, rewards, this month and the last deposit of one game room', async () => {
  const conn = fakeConn({ last: [{ transaction_amount: '45.00', transaction_status: 'Pending', transaction_datetime: '2026-12-22 09:14:00' }] });
  const summary = await getHomeSummary('12125550100', 2, conn, { now: new Date('2026-12-22T15:00:00Z') });
  assert.deepEqual(summary, {
    points: 3500,
    pointsPerDollar: 500,
    rewards: { total: 35.5, thisMonth: 10 },
    recentDeposits: { amount: 240, count: 6 },
    lastDeposit: { amount: 45, status: 'Pending', at: '2026-12-22T09:14:00-05:00' },
  });
  assert.equal(conn.queries.find((query) => query.sql.includes('AS deposits')).params.at(-1), '2026-11-23 00:00:00', 'today and the 29 days before');
  // Every query is about this game room only.
  assert.ok(conn.queries.every((query) => query.params.includes(2)));
});

test('a new player has zeros and no last deposit', async () => {
  const summary = await getHomeSummary('12125550100', 1, fakeConn());
  assert.equal(summary.lastDeposit, null);
});
