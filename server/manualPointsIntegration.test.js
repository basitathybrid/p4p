// End to end on a real database: only runs with HAND_IT=1, NODE_ENV=test and a migrated database named *_test.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.HAND_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Only a grandmaster adds points by hand, each tap once', { skip: !ready && 'needs HAND_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'hand-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signBasicToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const { getPointsSummary } = require('./gameCredit');
  const { bonusStatus } = require('./bonusRules');
  const { readPlayers } = require('./leaderboard');
  const [phone, pending] = ['12125550861', '12125550862'];
  const clean = async () => {
    for (const table of ['manual_points', 'applications']) await db.query(`DELETE FROM ${table} WHERE phone IN (?)`, [[phone, pending]]);
    await db.query('DELETE FROM game_credit_requests WHERE customer_phone = ?', [phone]);
    await db.query("DELETE FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ?", [phone]);
    await db.query("DELETE FROM supervisors WHERE username LIKE 'hand-test-%'");
  };
  await clean();
  await db.query('INSERT INTO game_credit_settings (game_room_id, points_per_dollar) VALUES (1, 100) ON DUPLICATE KEY UPDATE points_per_dollar = 100');
  for (const [number, status] of [[phone, 'approved'], [pending, 'pending_review']]) {
    await db.query('INSERT INTO applications (phone, name, email, profile_id, status, game_room_id, submitted_at) VALUES (?, ?, ?, ?, ?, 1, NOW())', [number, 'Ann Test', `h${number}@example.test`, `H-${number}`, status]);
  }
  const staff = {};
  for (const [name, owner, master] of [['grand', 1, 1], ['master', 0, 1], ['plain', 0, 0]]) {
    const [made] = await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_master, is_platform_owner, is_active) VALUES (?, ?, 'x', ?, 1, ?, ?, 1)", [`hand-test-${name}`, `hand-${name}@example.test`, `Hand ${name}`, master, owner]);
    staff[name] = signSupervisorToken({ id: made.insertId, username: `hand-test-${name}`, name: `Hand ${name}`, gameRoomId: 1 });
  }
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    await clean();
    await db.end();
  });
  const call = async (token, path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/supervisor/manual-points/players/${path}`, { method: body ? 'POST' : 'GET', headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const earned = async () => (await getPointsSummary(phone, 1)).earned;
  const gift = (points, key, note) => ({ points, key, note });

  const limitBefore = (await bonusStatus(db, phone, 1)).leftPoints;
  for (const token of [staff.master, staff.plain, signCustomerToken(phone, 1), signBasicToken ? signBasicToken({ id: 1, username: 'hand-test-basic', name: 'B', gameRoomId: 1 }) : '', '']) {
    assert.ok([401, 403].includes((await call(token, phone, gift(500, 'refused-key-1'))).status));
    assert.ok([401, 403].includes((await call(token, phone)).status));
  }
  assert.equal(await earned(), 0);

  const added = await call(staff.grand, phone, gift(500, 'first-key-1', 'Happy Hour'));
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.deepEqual([added.body.available, added.body.given[0].points, added.body.given[0].by, added.body.given[0].note], [500, 500, 'Hand grand', 'Happy Hour']);
  await Promise.all(Array.from({ length: 6 }, () => call(staff.grand, phone, gift(500, 'first-key-1', 'Happy Hour'))));
  assert.equal(await earned(), 500, 'the same tap counts once');
  assert.equal((await call(staff.grand, phone, gift(700, 'first-key-1'))).status, 409);
  const [notes] = await db.query("SELECT title, message FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ?", [phone]);
  assert.deepEqual(notes.map((row) => [row.title, row.message]), [['You got 500 points 🎉', 'Happy Hour']]);
  assert.equal((await readPlayers(1, 'today')).find((player) => player.name === 'Ann')?.points, 500);
  assert.equal((await bonusStatus(db, phone, 1)).leftPoints, limitBefore, 'not part of the Bronze limit');

  assert.equal((await call(staff.grand, pending, gift(5, 'pending-key'))).status, 404);
  assert.equal((await call(staff.grand, phone, gift(100001, 'too-many-key'))).status, 400);

  // Used points stay; unused ones can be taken back, once.
  const id = added.body.given[0].id;
  await db.query("INSERT INTO game_credit_requests (customer_phone, amount_dollars, points, points_per_dollar, game_name, game_username, game_room_id, status) VALUES (?, 1, 100, 100, 'x', 'x', 1, 'pending')", [phone]);
  assert.equal((await call(staff.grand, `${phone}/${id}/take-back`, {})).status, 409);
  await db.query('DELETE FROM game_credit_requests WHERE customer_phone = ?', [phone]);
  assert.equal((await call(staff.master, `${phone}/${id}/take-back`, {})).status, 403);
  const back = await call(staff.grand, `${phone}/${id}/take-back`, {});
  assert.deepEqual([back.status, back.body.available, back.body.given[0].takenBack], [200, 0, true]);
  assert.equal((await call(staff.grand, `${phone}/${id}/take-back`, {})).status, 200);
  assert.equal(await earned(), 0);
  const [log] = await db.query("SELECT action FROM audit_logs WHERE target_id = ? AND action LIKE '%by_hand%' ORDER BY id DESC LIMIT 2", [phone]);
  assert.deepEqual(log.map((row) => row.action), ['points_by_hand_taken_back', 'points_added_by_hand']);
});
