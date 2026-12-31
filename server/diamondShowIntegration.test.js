// "Diamond status unlocked", end to end: one time per player, only in Freeplay Kingz. Only runs with
// DIAMOND_IT=1, NODE_ENV=test and a migrated database named *_test.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.DIAMOND_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Diamond show: once, for whoever becomes Diamond in Freeplay Kingz', { skip: !ready && 'needs DIAMOND_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET = 'diamond-show-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken } = require('./auth');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const [GOLD, FREE, WAITING] = ['12125550901', '12125550902', '12125550903'];
  const PHONES = [GOLD, FREE, WAITING];
  const clean = async () => {
    for (const table of ['free_tier_players', 'customer_usage', 'customer_login_days', 'applications']) await run(`DELETE FROM ${table} WHERE phone IN (?)`, [PHONES]);
    await run('DELETE FROM customers WHERE phone IN (?)', [PHONES]);
    await run("DELETE FROM game_room_features WHERE game_room_id IN (1, 77) AND feature_key IN ('diamond_show', 'birthday_freeplay')");
  };
  await clean();
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  for (const phone of PHONES) {
    await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x')", [phone]);
    for (const room of [1, 77]) await run('INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, player_id, status, submitted_at, signed_up_at_utc) VALUES (?, ?, ?, ?, ?, ?, 1234567, ?, NOW(), UTC_TIMESTAMP())', [phone, room, 'it', 'ZZ Player', `d${phone}@example.test`, `D-${phone.slice(-3)}`, phone === WAITING ? 'pending_review' : 'approved']);
  }
  const setTier = (phone, room, tier) => run('INSERT INTO customer_usage (phone, game_room_id, reward_tier) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE reward_tier = VALUES(reward_tier)', [phone, room, tier]);
  await setTier(GOLD, 1, 'Gold');
  await setTier(GOLD, 77, 'Diamond');

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await clean(); await db.end(); });
  const call = async (method, path, phone, room = 1) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/customer/${path}`, { method, headers: { Authorization: `Bearer ${signCustomerToken(phone, room)}` } });
    return { status: response.status, body: await response.json() };
  };
  const show = async (phone, room) => { const { status, body } = await call('GET', 'session', phone, room); assert.equal(status, 200); return body.diamondShow; };

  assert.equal(await show(GOLD), null, 'Gold is not Diamond');
  assert.equal(await show(GOLD, 77), null, 'never in another game room');

  // Earned with deposits (or set by staff): it stays due until it was seen.
  await setTier(GOLD, 1, 'Diamond');
  const first = await show(GOLD);
  assert.deepEqual([first.birthday, first.days > 0, 'cashback' in first], [true, true, true]);
  assert.ok(await show(GOLD), 'closed halfway: it comes again');
  assert.equal((await call('POST', 'diamond-seen', GOLD)).status, 200);
  assert.equal((await call('POST', 'diamond-seen', GOLD)).status, 200, 'twice does no harm');
  assert.equal(await show(GOLD), null);
  // Lost and won again: only the first time.
  await setTier(GOLD, 1, 'Bronze');
  await setTier(GOLD, 1, 'Diamond');
  assert.equal(await show(GOLD), null);

  // The Diamond Welcome Month: also a player without a single deposit.
  assert.equal(await show(FREE), null);
  await run("INSERT INTO free_tier_players (phone, game_room_id, tier, program_started_at, restarts, days, from_eastern, to_eastern, ends_on, starts_at, ends_at) VALUES (?, 1, 'Diamond', UTC_TIMESTAMP(), 1, 30, UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 DAY), DATE_ADD(UTC_DATE(), INTERVAL 29 DAY), UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 DAY))", [FREE]);
  assert.equal((await show(FREE)).days, 30);
  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'birthday_freeplay', 0)");
  assert.equal((await show(FREE)).birthday, false, 'a reward that is off is not promised');

  assert.equal(await show(WAITING), undefined, 'not before they are approved');
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/customer/diamond-seen`, { method: 'POST' })).status, 401);

  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'diamond_show', 0)");
  assert.equal(await show(FREE), null, 'switched off');
});
