const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'basic-tier-thresholds-test-secret';

const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true; // staff accounts here are all switched on
// Every game room has every feature switched on in these tests.
require('./roomFeatures').readFeatureRows = async () => [];
const { app } = require('./index');
// The supervisor in these tests is the room's master account.
require('./homeBanners').isMasterSupervisor = async () => true;
const { signBasicUserToken, signSupervisorToken } = require('./auth');

test('supervisor can update tier thresholds and the change is audited', async () => {
  const originalGetConnection = db.getConnection;
  const auditInserts = [];
  const updates = [];
  db.getConnection = async () => ({
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      if (sql.includes('FROM tier_thresholds')) {
        return [[
          { name: 'Bronze', minimum: 0 },
          { name: 'Silver', minimum: 5000 },
          { name: 'Gold', minimum: 10000 },
          { name: 'Diamond', minimum: 15000 },
        ]];
      }
      if (sql.includes('UPDATE tier_thresholds')) {
        updates.push(params);
        return [{}];
      }
      if (sql.includes('SELECT phone, reward_tier')) {
        // Only the supervisor's own game room's players are re-tiered.
        assert.match(sql, /FROM customer_usage WHERE game_room_id = \?/);
        assert.deepEqual(params, [1]);
        return [[]];
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        auditInserts.push(params);
        return [{ affectedRows: 1 }];
      }
      if (sql.includes("tier_welcome_month")) return [[{ active: 0 }]];
      throw new Error(`Unexpected query: ${sql}`);
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/tier-thresholds`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${signSupervisorToken({ id: 12, name: 'Jordan Lee', username: 'jordan' })}`,
      },
      body: JSON.stringify({
        thresholds: [
          { name: 'Bronze', minimum: 0 },
          { name: 'Silver', minimum: 4000 },
          { name: 'Gold', minimum: 9000 },
          { name: 'Diamond', minimum: 14000 },
        ],
      }),
    });

    assert.equal(response.status, 200);
    assert.equal(updates.length, 4);
    assert.equal(auditInserts.length, 1);
    assert.equal(auditInserts[0][1], 'Jordan Lee');
    assert.equal(auditInserts[0][2], 'supervisor');
    assert.equal(auditInserts[0][3], 'tier_thresholds_updated');
  } finally {
    db.getConnection = originalGetConnection;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('staff (basic users) see tier thresholds read only: saving is refused', async () => {
  const originalGetConnection = db.getConnection;
  let touched = false;
  db.getConnection = async () => { touched = true; throw new Error('should not reach the database'); };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/tier-thresholds`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signBasicUserToken({ id: 12, name: 'Jordan Lee' })}` },
      body: JSON.stringify({ thresholds: [{ name: 'Bronze', minimum: 0 }, { name: 'Silver', minimum: 1 }, { name: 'Gold', minimum: 2 }, { name: 'Diamond', minimum: 3 }] }),
    });
    assert.equal(response.status, 403);
    assert.equal(touched, false);
  } finally {
    db.getConnection = originalGetConnection;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('staff can read daily missions but not add, change or delete them', async () => {
  const originalQuery = db.query;
  db.query = async (sql) => {
    if (sql.includes('FROM daily_missions')) return [[]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/supervisor/missions`;
  const auth = { Authorization: `Bearer ${signBasicUserToken({ id: 12, name: 'Jordan Lee' })}`, 'Content-Type': 'application/json' };
  try {
    assert.equal((await fetch(base, { headers: auth })).status, 200);
    assert.equal((await fetch(base, { method: 'POST', headers: auth, body: '{}' })).status, 403);
    assert.equal((await fetch(`${base}/1`, { method: 'PUT', headers: auth, body: '{}' })).status, 403);
    assert.equal((await fetch(`${base}/1/status`, { method: 'PATCH', headers: auth, body: '{}' })).status, 403);
    assert.equal((await fetch(`${base}/1`, { method: 'DELETE', headers: auth })).status, 403);
  } finally {
    db.query = originalQuery;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('staff can read birthday lists but not approve, reject, give or change dates', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/birthday`;
  const auth = { Authorization: `Bearer ${signBasicUserToken({ id: 12, name: 'Jordan Lee' })}`, 'Content-Type': 'application/json' };
  try {
    for (const [method, path] of [
      ['GET', '/verifications/1/image'],
      ['POST', '/verifications/1/approve'],
      ['POST', '/verifications/1/reject'],
      ['POST', '/freeplay/1/give'],
      ['PUT', '/birthdays/15550000002'],
    ]) {
      const response = await fetch(base + path, { method, headers: auth, body: method === 'GET' ? undefined : '{}' });
      assert.equal(response.status, 403, `${method} ${path}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
