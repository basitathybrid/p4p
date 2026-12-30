// End to end on a real database: only runs with MASTER_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.MASTER_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('promos, bonuses and reward settings are view only without master access', { skip: !ready && 'needs MASTER_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'master-only-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signSupervisorToken } = require('./auth');
  await db.query('DELETE FROM game_room_features');
  const supervisor = async (name, isMaster) => {
    await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master) VALUES (?, ?, 'x', ?, 1, 1, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master)", [name, `${name}@example.test`, name, isMaster]);
    const [[{ id }]] = await db.query('SELECT id FROM supervisors WHERE username = ?', [name]);
    return signSupervisorToken({ id, username: name, name, gameRoomId: 1 });
  };
  const [master, other] = [await supervisor('it-only-master', 1), await supervisor('it-only-other', 0)];
  const phone = '12125550791';
  await db.query("INSERT INTO customers (phone, password_hash) VALUES (?, 'x') ON DUPLICATE KEY UPDATE phone = phone", [phone]).catch(() => {});
  await db.query("INSERT INTO applications (phone, game_room_id, profile_id, name, email, status, submitted_at) VALUES (?, 1, 'only-1', 'Only Test', 'only@example.test', 'approved', NOW()) ON DUPLICATE KEY UPDATE status = 'approved'", [phone]);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const call = async (token, method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
    });
    return { status: response.status, code: (await response.json().catch(() => null))?.code };
  };

  const changes = [
    ['PUT', '/promos/first_players'], ['PUT', '/promos/happy_hour'], ['PUT', '/promos/login_bonus'], ['POST', '/promos/first_players/remove'],
    ['POST', '/promos/runs/999999/approve'], ['POST', '/promos/awards/999999/approve'], ['POST', '/promos/awards/999999/remove'],
    ['PUT', '/championship/settings'], ['POST', '/championship/remove'], ['PUT', '/championship/exclusions'], ['POST', '/championship/winner'],
    ['PUT', '/spin/settings'], ['PUT', '/mini-games/settings'], ['PUT', '/promo-picture/first_players'], ['DELETE', '/promo-picture/first_players'], ['PUT', '/cashback/settings'], ['PUT', '/referrals/settings'], ['PUT', '/game-credit/config'],
    ['POST', '/supervisor/tier-welcome/start'], ['PUT', '/supervisor/tier-welcome'], ['POST', '/supervisor/tier-welcome/stop'],
    ['PUT', '/tier-thresholds'], ['PUT', '/tier-period'], ['POST', `/review/customers/${phone}/tier`], ['POST', `/review/customers/${phone}/tier/revert`],
    ['PUT', `/bonus/players/${phone}`], ['POST', '/supervisor/missions'], ['PUT', '/supervisor/missions/999999'],
    ['PATCH', '/supervisor/missions/999999/status'], ['DELETE', '/supervisor/missions/999999'],
    ['POST', '/feed/manage/rewards/999999/stop'], ['POST', '/feed/manage/rewards/winners/999999/remove'],
    ['POST', '/feed/posts', { body: 'Comment and win', reward: { amount: 5, spots: 10, days: 3 } }],
  ];
  for (const [method, path, body = {}] of changes) {
    assert.deepEqual(await call(other, method, path, body), { status: 403, code: 'MASTER_ONLY' }, `${method} ${path}`);
    // An empty or unknown change is wrong for the master account too, but never for this reason. A
    // step that needs no details is not tried, so nothing of the test room changes.
    if (/remove$|stop$|winner$|revert$|posts$/.test(path)) continue;
    const allowed = await call(master, method, path, body);
    assert.notEqual(allowed.code, 'MASTER_ONLY', `${method} ${path}`);
    assert.ok(allowed.status < 500, `${method} ${path}: ${allowed.status}`);
  }

  // Everyone can still look.
  for (const path of ['/promos/manage', '/championship/manage', '/spin/manage', '/mini-games/manage', '/cashback/manage', '/referrals/manage', '/game-credit/config', '/tier-thresholds', '/supervisor/missions', '/supervisor/tier-welcome', '/feed/manage/rewards', `/bonus/players/${phone}`]) {
    assert.equal((await call(other, 'GET', path)).status, 200, path);
  }
  // Daily work stays with every supervisor: these fail only because there is nothing to answer.
  for (const path of ['/referrals/999999/approve', '/referrals/999999/block', '/game-credit/requests/999999/complete', '/game-accounts/requests/999999/reject', '/birthday/freeplay/999999/give', '/birthday/verifications/999999/approve']) {
    const answer = await call(other, 'POST', path, {});
    assert.ok([400, 404, 409].includes(answer.status), `${path}: ${answer.status} ${answer.code}`);
  }
});
