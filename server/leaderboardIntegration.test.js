// End to end on a real database: only runs with BOARD_IT=1, NODE_ENV=test and a migrated database named *_test.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.BOARD_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The leaderboard adds up every way to earn points', { skip: !ready && 'needs BOARD_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'board-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken } = require('./auth');
  const { getPointsSummary } = require('./gameCredit');
  const { easternDateString } = require('./easternTime');
  const { firstDay, forgetBoard } = require('./leaderboard');
  const phones = ['12125550801', '12125550802', '12125550803', '12125550804'];
  const tables = ['customer_points_ledger', 'deposit_points', 'daily_spins', 'mini_game_runs', 'promo_awards', 'feed_comment_awards', 'cashback_deposits', 'cashback_payments', 'game_credit_requests', 'player_room_exits'];
  const clean = async () => {
    await db.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of tables) await db.query(`DELETE FROM ${table} WHERE ${table === 'game_credit_requests' ? 'customer_phone' : 'phone'} IN (?)`, [phones]);
    await db.query('DELETE FROM referrals WHERE inviter_phone IN (?) OR friend_phone IN (?)', [phones, phones]);
  };
  const conn = await db.getConnection();
  const columns = async (table) => (await conn.query(`SHOW COLUMNS FROM ${table}`))[0];
  await conn.query('SET SESSION FOREIGN_KEY_CHECKS = 0');
  // A row with only what matters here; the rest of the required columns get something that fits.
  let number = Date.now() % 1e8;
  const add = async (table, row) => {
    const full = { ...row };
    for (const column of await columns(table)) {
      if (column.Field in full || column.Null === 'YES' || column.Default !== null || /auto_increment|GENERATED/i.test(column.Extra)) continue;
      number += 1;
      full[column.Field] = /^enum/.test(column.Type) ? column.Type.match(/'([^']*)'/)[1] : /date|time/.test(column.Type) ? '2026-12-01 00:00:00' : /int|decimal/.test(column.Type) ? number % 1e6 : /json/.test(column.Type) ? '{}' : String(number).slice(-Math.min(8, Number(column.Type.match(/\((\d+)/)?.[1] || 8)));
    }
    await conn.query(`INSERT INTO ${table} SET ?`, [full]);
  };
  await clean();
  await db.query('DELETE FROM applications WHERE phone IN (?)', [phones]);
  const names = ['Ann Secretname', 'Bo Hiddenname', 'Cy Privatename', 'Di Waitingname'];
  for (const [index, phone] of phones.entries()) {
    await add('applications', { phone, name: names[index], email: `b${phone}@example.test`, profile_id: `B-${phone}`, status: index === 3 ? 'pending_review' : 'approved', game_room_id: 1, submitted_at: '2026-01-01 00:00:00', signed_up_at_utc: '2026-01-01 00:00:00', lounge_nickname: index === 1 ? 'QueenBee' : null });
  }
  await db.query('INSERT INTO game_credit_settings (game_room_id, points_per_dollar) VALUES (1, 100) ON DUPLICATE KEY UPDATE points_per_dollar = 100');
  await db.query("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'leaderboard', 1) ON DUPLICATE KEY UPDATE enabled = 1");
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    await clean();
    await db.query('DELETE FROM applications WHERE phone IN (?)', [phones]);
    conn.release();
    await db.end();
  });
  const load = async (phone, period = 'all', room = 1) => {
    forgetBoard(1);
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/leaderboard?period=${period}`, { headers: { Authorization: `Bearer ${signCustomerToken(phone, room)}` } });
    return { status: response.status, body: await response.json() };
  };
  const ours = (answer) => answer.body.players.filter(({ name }) => ['Ann', 'QueenBee', 'Cy', 'Di'].includes(name)).map(({ name, points }) => [name, points]);

  const now = new Date();
  const [[{ local, utc }]] = await db.query("SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') AS local, DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%d %H:%i:%s') AS utc");
  const today = easternDateString(now);
  const [ann, bo, cy, di] = phones;
  // Ann: 1 + 2 + 4 + 8 + 16 + 32 + 64 + $1.28 of cashback = 255, one of each way to earn.
  await add('customer_points_ledger', { phone: ann, game_room_id: 1, points: 1, created_at: local });
  await add('deposit_points', { phone: ann, game_room_id: 1, points: 2, created_at: local });
  await add('daily_spins', { phone: ann, game_room_id: 1, points: 4, drawn_points: 4, spin_day: today, created_at: local });
  await add('mini_game_runs', { phone: ann, game_room_id: 1, points: 8, created_at: local });
  await add('promo_awards', { phone: ann, game_room_id: 1, points: 16, status: 'given', created_at: local });
  await add('feed_comment_awards', { phone: ann, game_room_id: 1, points: 32, status: 'given', created_at: local });
  await add('referrals', { inviter_phone: ann, friend_phone: bo, game_room_id: 1, inviter_points: 64, friend_points: 100, status: 'rewarded', rewarded_at_utc: utc, joined_at_utc: utc });
  await add('cashback_deposits', { phone: ann, game_room_id: 1, amount: 1.28, deposited_at: `${today} 00:00:00` });
  // Not given (yet), so not collected.
  await add('promo_awards', { phone: ann, game_room_id: 1, points: 9000, status: 'waiting', created_at: local });
  // Bo: 100 as the friend, and 500 long ago. Claiming points takes nothing off the board.
  await add('customer_points_ledger', { phone: bo, game_room_id: 1, points: 500, created_at: '2026-06-01 00:00:00' });
  await add('game_credit_requests', { customer_phone: bo, game_room_id: 1, points: 500, status: 'completed', created_at: local });
  // Cy left the room and came back: only what came after counts. Di is not approved.
  await add('customer_points_ledger', { phone: cy, game_room_id: 1, points: 7000, created_at: '2026-06-01 00:00:00' });
  await add('player_room_exits', { phone: cy, game_room_id: 1, left_at: '2026-07-01 00:00:00', left_at_utc: '2026-07-01 00:00:00', left_at_eastern: '2026-07-01 00:00:00' });
  await add('daily_spins', { phone: cy, game_room_id: 1, points: 20, drawn_points: 20, spin_day: today, created_at: local });
  await add('customer_points_ledger', { phone: di, game_room_id: 1, points: 9999, created_at: local });

  assert.deepEqual(ours(await load(ann, 'today')), [['Ann', 255], ['QueenBee', 100], ['Cy', 20]]);
  assert.deepEqual(ours(await load(ann, 'week')), [['Ann', 255], ['QueenBee', 100], ['Cy', 20]]);
  const ever = await load(ann, 'all');
  assert.deepEqual(ours(ever), [['QueenBee', 600], ['Ann', 255], ['Cy', 20]]);
  for (const [phone, name] of [[ann, 'Ann'], [bo, 'QueenBee'], [cy, 'Cy']]) {
    assert.equal(ever.body.players.find((player) => player.name === name).points, (await getPointsSummary(phone, 1)).earned, `${name}: the same as their own page says`);
  }
  for (const secret of ['Secretname', 'Hiddenname', ...phones]) assert.ok(!JSON.stringify(ever.body).includes(secret), secret);
  assert.deepEqual([ever.body.me.name, ever.body.me.own, ever.body.players.filter((player) => player.own).length], ['Ann', true, 1]);
  assert.equal((await load(di)).status, 403);

  // A minute before the week began counts for all time only.
  const [[{ before }]] = await db.query('SELECT DATE_FORMAT(TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()) - 60, ?), \'%Y-%m-%d %H:%i:%s\') AS `before`', [require('./easternTime').easternIso(`${firstDay('week', now)} 00:00:00`).slice(0, 19).replace('T', ' ')]);
  await add('customer_points_ledger', { phone: cy, game_room_id: 1, points: 1000, created_at: before });
  assert.deepEqual(ours(await load(ann, 'week')).at(-1), ['Cy', 20]);
  assert.deepEqual(ours(await load(ann, 'all'))[0], ['Cy', 1020]);

  // Cashback the staff paid out by hand is in no period.
  await add('cashback_payments', { phone: ann, game_room_id: 1, amount: 1, paid_at_utc: utc, undone_at_utc: null });
  for (const period of ['today', 'week', 'all']) assert.equal(ours(await load(ann, period)).find(([name]) => name === 'Ann')[1], 155, period);
  assert.equal((await getPointsSummary(ann, 1)).earned, 155);

  await db.query("DELETE FROM game_room_features WHERE feature_key = 'leaderboard'");
  assert.equal((await load(ann)).status, 403, 'its own switch for each game room');
});
