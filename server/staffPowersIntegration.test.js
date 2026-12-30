// What a game room's master hands to a basic user, box by box, on a real database: only runs with
// STAFF_POWERS_IT=1, NODE_ENV=test and a database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');
const { AREAS, MANAGE, NEEDS } = require('./staffAccess');

const ready = process.env.STAFF_POWERS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

// One look and one change per box. A change is sent empty or wrong, so nothing is saved: only who may ask counts.
const WORK = {
  phone_changes: [['GET', '/phone-changes'], ['POST', '/phone-changes/999999/reject']],
  signup_problems: [['GET', '/signup-problems/summary'], ['POST', '/signup-problems/contacted', {}]],
  scanner: [['GET', '/supervisor/scan'], ['POST', '/supervisor/scan', {}]],
  manage_players: [['DELETE', '/supervisor/players/0000000000'], ['PUT', '/bonus/players/0000000000', {}], ['POST', '/review/customers/0000000000/tier', {}]],
  transactions: [['GET', '/supervisor/transactions']],
  credit_requests: [['GET', '/game-credit/summary'], ['GET', '/game-credit/requests'], ['POST', '/game-credit/requests/999999/complete']],
  change_credit: [['PUT', '/game-credit/config', {}]],
  game_accounts: [['GET', '/game-accounts/requests'], ['POST', '/game-accounts/requests/999999/complete', {}]],
  change_tiers: [['GET', '/supervisor/tier-configuration'], ['PUT', '/tier-thresholds', {}], ['PUT', '/tier-period', {}]],
  change_missions: [['POST', '/supervisor/missions', {}], ['DELETE', '/supervisor/missions/999999']],
  give_birthday: [['POST', '/birthday/freeplay/999999/give', {}], ['PUT', '/birthday/birthdays/0000000000', {}]],
  check_ids: [['POST', '/birthday/verifications/999999/approve', {}]],
  cashback: [['GET', '/cashback/manage'], ['PUT', '/cashback/settings', {}]],
  promos: [['GET', '/promos/manage'], ['PUT', '/promos/happy_hour', {}], ['PUT', '/championship/settings', {}], ['GET', '/feed/manage/rewards'], ['POST', '/feed/manage/rewards/999999/stop']],
  daily_spin: [['GET', '/spin/manage'], ['PUT', '/spin/settings', {}]],
  referrals: [['GET', '/referrals/manage'], ['PUT', '/referrals/settings', {}], ['POST', '/referrals/999999/approve']],
  community: [['GET', '/feed/me'], ['GET', '/feed/posts']],
  lounge: [['GET', '/lounge/reports'], ['DELETE', '/lounge/bans/0000000000']],
  banners: [['GET', '/banners/manage'], ['GET', '/room-logo/manage'], ['DELETE', '/banners/manage/999999']],
  games: [['GET', '/games/manage/order'], ['PUT', '/games/manage/order', {}]],
  messages: [['GET', '/supervisor/messages']],
  analytics: [['GET', '/supervisor/room-numbers']],
  audit: [['GET', '/supervisor/audit-logs']],
  incidents: [['GET', '/support/incident-reports']],
  feature_requests: [['GET', '/supervisor/feature-requests'], ['POST', '/supervisor/feature-requests', {}]],
};
// Never, whatever is ticked: staff accounts, and what belongs to the grandmaster.
const NEVER = [
  ['GET', '/staff'], ['POST', '/staff', {}], ['PUT', '/staff/basic/1/access', { access: ['chat'] }], ['PUT', '/staff/supervisor/1/master', { master: true }],
  ['GET', '/staff/room-link'], ['GET', '/supervisor/game-rooms'], ['GET', '/supervisor/gameroom-requests'], ['GET', '/features/rooms'], ['POST', '/features/rooms', {}],
  ['PUT', '/features/rooms/1/game_credit', { enabled: false }], ['GET', '/payfe-sync'], ['PUT', '/supervisor/feature-requests/1', { status: 'done' }],
  ['GET', '/supervisor/profile'], ['PUT', '/supervisor/profile', {}], ['GET', '/supervisor/uploads'], ['GET', '/supervisor/push/me'],
];

test('a master hands over any work, and nothing more opens', { skip: !ready && 'needs STAFF_POWERS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'staff-powers-integration-secret';
  assert.deepEqual(Object.keys(WORK), Object.keys(MANAGE), 'every box is tested');
  const db = require('./db');
  const { app } = require('./index');
  const { signSupervisorToken, signBasicUserToken } = require('./auth');
  const stamp = Date.now().toString().slice(-7);
  const [{ insertId: room }] = await db.query("INSERT INTO game_rooms (room_code, name) VALUES (?, 'Powers Test')", [stamp]);
  const supervisor = async (name, isOwner) => (await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, 1, ?)", [`${name}${stamp}`, `${name}${stamp}@example.test`, name, room, isOwner]))[0].insertId;
  const grandId = await supervisor('pw-grand', 1);
  const masterId = await supervisor('pw-master', 0);
  const master = signSupervisorToken({ id: masterId, username: 'pw-master', name: 'pw-master', gameRoomId: room });
  // The basic user gets the very number the grandmaster has among the supervisors: it must mean nothing.
  await db.query('DELETE FROM basic_users WHERE id = ? AND username LIKE ?', [grandId, 'pw-%']);
  await db.query("INSERT INTO basic_users (id, username, email, password_hash, full_name, game_room_id, is_active) VALUES (?, ?, ?, 'x', 'Pat Powers', ?, 1)", [grandId, `pw-pat${stamp}`, `pw-pat${stamp}@example.test`, room]);
  const pat = signBasicUserToken({ id: grandId, username: `pw-pat${stamp}`, name: 'Pat Powers', gameRoomId: room });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.query('DELETE FROM basic_users WHERE id = ? AND username = ?', [grandId, `pw-pat${stamp}`]);
    await db.query('DELETE FROM feed_posts WHERE game_room_id = ?', [room]);
    await db.query('DELETE FROM supervisors WHERE id IN (?)', [[grandId, masterId]]);
    await db.query('DELETE FROM game_rooms WHERE id = ?', [room]).catch(() => {});
    await db.end();
  });
  const call = async (token, method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const give = async (areas) => {
    const given = await call(master, 'PUT', `/staff/basic/${grandId}/access`, { access: areas });
    assert.equal(given.status, 200, JSON.stringify(given.body));
  };
  const withNeeds = (area) => (area ? [...withNeeds(NEEDS[area]), area] : []);
  const closed = async (list, why) => { for (const [method, path, body] of list) assert.equal((await call(pat, method, path, body)).status, 403, `${why}: ${method} ${path}`) };
  const others = (area) => Object.entries(WORK).filter(([name]) => name !== area && !withNeeds(area).includes(name)).flatMap(([, list]) => list);

  // Nothing chosen yet: as before, no supervisor's work at all.
  await closed([...Object.values(WORK).flat(), ...NEVER], 'nothing chosen');

  for (const area of Object.keys(WORK)) {
    await give(withNeeds(area));
    for (const [method, path, body] of WORK[area]) {
      const { status, body: answer } = await call(pat, method, path, body);
      assert.ok(![401, 403, 500].includes(status), `${area}: ${method} ${path} → ${status} ${JSON.stringify(answer)}`);
    }
    // Setting a tier by hand is part of both boxes.
    await closed(others(area).filter(([, path]) => !(area === 'change_tiers' && path.startsWith('/review/customers'))), `only ${area}`);
    await closed(NEVER, `only ${area}`);
  }

  // Everything ticked, with the grandmaster's number: still no staff, no other game room, nothing of a grandmaster.
  await give(AREAS);
  await closed(NEVER, 'everything');
  assert.equal((await call(pat, 'GET', '/supervisor/room-numbers?room=all')).body.owner ?? false, false);
  assert.equal((await call(pat, 'GET', '/supervisor/feature-requests')).body.owner ?? false, false);
  assert.equal((await call(pat, 'GET', '/game-credit/config')).body.canEdit, true);
  const elsewhere = signBasicUserToken({ id: grandId, username: `pw-pat${stamp}`, name: 'Pat Powers', gameRoomId: 1 });
  assert.equal((await call(elsewhere, 'GET', '/game-credit/requests')).status, 401, 'no other game room');

  // What they do carries their own name, not the grandmaster's.
  const posted = await call(pat, 'POST', '/feed/posts', { body: 'Hello from the staff' });
  assert.equal(posted.status, 201, JSON.stringify(posted.body));
  const [[post]] = await db.query('SELECT author_name, author_id FROM feed_posts WHERE game_room_id = ?', [room]);
  assert.deepEqual([post.author_name, post.author_id], ['Pat Powers', `b${grandId}`]);
  const [[log]] = await db.query("SELECT actor_name, actor_role FROM audit_logs WHERE game_room_id = ? AND actor_role = 'basic' ORDER BY id DESC LIMIT 1", [room]);
  assert.deepEqual([log?.actor_name, log?.actor_role], ['Pat Powers', 'basic']);

  // The Promos box alone posts nothing without a reward.
  await give(['promos']);
  assert.equal((await call(pat, 'POST', '/feed/posts', { body: 'Only a post' })).status, 403);

  // Taken away: closed at once with the same sign-in. A box without the one it needs is refused.
  await give(['chat']);
  await closed([...Object.values(WORK).flat().filter(([, path]) => !path.startsWith('/support')), ...NEVER], 'taken away');
  assert.equal((await call(master, 'PUT', `/staff/basic/${grandId}/access`, { access: ['manage_players'] })).status, 400);
});
