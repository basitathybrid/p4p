const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'customer-transactions-test-secret';

const db = require('./db');
const { app } = require('./index');
const { signCustomerToken } = require('./auth');
// These tests are not about room membership: every player sign-in counts as a member.
require('./gameRooms').isActiveMember = async () => true;

test('customer transaction history is customer-scoped and paginated', async () => {
  const originalQuery = db.query;
  const queries = [];
  db.query = async (sql, params = []) => {
    queries.push({ sql, params });
    if (sql.includes('SELECT status FROM applications')) return [[{ status: 'approved' }]];
    if (sql.includes('COUNT(*) AS total FROM transactions')) return [[{ total: 26 }]];
    if (sql.includes('FROM transactions WHERE phone = ? AND game_room_id = ? AND transaction_type IN (\'send\', \'receive\') ORDER BY')) return [[{
      transaction_datetime: '2026-11-23 12:00:00',
      transaction_type: 'send',
      transaction_amount: '25.00',
      transaction_amount_sats: '2500000',
      transaction_status: 'completed',
      transaction_system: 'P3M',
      gr_name: 'Golden Dragon',
      transaction_id: 'TX-1',
    }]];
    throw new Error(`Unexpected query: ${sql}`);
  };

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/customer/transactions`;
  const phone = '19195550147';

  try {
    assert.equal((await fetch(base)).status, 401);
    const response = await fetch(`${base}?page=99`, {
      headers: { Authorization: `Bearer ${signCustomerToken(phone)}` },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, 'approved');
    assert.deepEqual(body.pagination, { page: 2, pageSize: 25, pageCount: 2, total: 26 });
    assert.equal(body.transactions[0].transaction_id, 'TX-1');
    assert.deepEqual(queries[0].params, [phone, 1]);
    assert.deepEqual(queries[1].params, [phone, 1]);
    assert.deepEqual(queries[2].params, [phone, 1, 25, 25]);
    assert.match(queries[2].sql, /WHERE phone = \?/);
    // Purchases and sales are left out of the list and of its total.
    for (const query of [queries[1], queries[2]]) assert.match(query.sql, /transaction_type IN \('send', 'receive'\)/);
    assert.match(queries[2].sql, /ORDER BY transaction_datetime DESC, transaction_id DESC/);
  } finally {
    db.query = originalQuery;
    await new Promise((resolve) => server.close(resolve));
  }
});