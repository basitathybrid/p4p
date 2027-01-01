// End to end on a real database: only runs with MONTH_IT=1, NODE_ENV=test and a migrated database named *_test.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.MONTH_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The monthly leaderboard gives each of the six their points once', { skip: !ready && 'needs MONTH_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'month-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { getPointsSummary } = require('./gameCredit');
  const { runMonthlyBoard, monthlyBoardFor } = require('./monthlyBoard');
  const phones = ['12125550871', '12125550872', '12125550873', '12125550874', '12125550875'];
  const [ann, bo, cy, di, ed] = phones;
  // A month far away, so nothing else in this database takes part.
  const february = new Date('2031-02-01T15:00:00Z');
  const conn = await db.getConnection();
  await conn.query('SET SESSION FOREIGN_KEY_CHECKS = 0');
  const clean = async () => {
    for (const table of ['manual_points', 'monthly_board_winners', 'monthly_board_seen', 'customer_points_ledger', 'transactions', 'mini_game_runs', 'applications', 'bonus_unlocks', 'cashback_deposits']) await conn.query(`DELETE FROM ${table} WHERE phone IN (?)`, [phones]);
    for (const table of ['monthly_board_winners', 'monthly_board_seen', 'monthly_boards', 'monthly_board_settings']) await conn.query(`DELETE FROM ${table} WHERE game_room_id = 1`);
    await conn.query("DELETE FROM notifications WHERE recipient_role = 'customer' AND recipient_id IN (?)", [phones]);
    await conn.query("DELETE FROM supervisors WHERE username LIKE 'month-test-%'");
  };
  let number = Date.now() % 1e8;
  const add = async (table, row) => {
    const full = { ...row };
    for (const column of (await conn.query(`SHOW COLUMNS FROM ${table}`))[0]) {
      if (column.Field in full || column.Null === 'YES' || column.Default !== null || /auto_increment|GENERATED/i.test(column.Extra)) continue;
      number += 1;
      full[column.Field] = /^enum/.test(column.Type) ? column.Type.match(/'([^']*)'/)[1] : /date|time/.test(column.Type) ? '2031-01-10 12:00:00' : /int|decimal/.test(column.Type) ? number % 1e6 : /json/.test(column.Type) ? '{}' : String(number);
    }
    await conn.query(`INSERT INTO ${table} SET ?`, [full]);
  };
  await clean();
  await db.query('INSERT INTO game_credit_settings (game_room_id, points_per_dollar) VALUES (1, 100) ON DUPLICATE KEY UPDATE points_per_dollar = 100');
  await db.query("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'monthly_board', 1) ON DUPLICATE KEY UPDATE enabled = 1");
  for (const [index, phone] of phones.entries()) {
    await add('applications', { phone, name: `Full Name ${index}`, email: `m${phone}@example.test`, profile_id: `M-${phone}`, status: 'approved', game_room_id: 1, submitted_at: '2026-01-01 00:00:00', id_needed: 0, left_at: null });
  }
  const send = (phone, amount, at, more = {}) => add('transactions', { phone, game_room_id: 1, transaction_type: 'send', transaction_status: 'completed', transaction_amount: amount, gr_name: 'Freeplay Kingz', transaction_datetime: at, ...more });
  const earn = (phone, points, at = '2031-01-10 12:00:00') => add('customer_points_ledger', { phone, game_room_id: 1, points, created_at: at });
  await send(ann, 95, '2031-01-31 23:59:00', { amount_before_fees: 100 });
  await send(bo, 99, '2031-01-05 10:00:00');
  await send(bo, 500, '2031-02-01 00:00:00'); // already the next month
  await send(cy, 40, '2031-01-05 10:00:00');
  await send(di, 30, '2031-01-05 10:00:00');
  await send(di, 900, '2031-01-05 10:00:00', { transaction_status: 'refunded' });
  await earn(ed, 700); await earn(bo, 600); await earn(ann, 50);
  await earn(cy, 5000, '2030-12-15 12:00:00');
  await add('cashback_deposits', { phone: cy, game_room_id: 1, amount: 90, deposited_at: '2031-01-09 10:00:00' });
  await add('manual_points', { phone: cy, game_room_id: 1, points: 9000, status: 'given', request_key: 'monthly:1:2030-12:test:1', created_at: '2031-01-01 12:00:00' });
  await add('mini_game_runs', { phone: cy, game_room_id: 1, points: 0, earned_points: 20, seen_points: 20, game: 'x', week_start: '2031-01-06', created_at: '2031-01-08 12:00:00' });
  const staff = {};
  for (const [name, owner] of [['grand', 1], ['master', 0]]) {
    const [made] = await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_master, is_platform_owner, is_active) VALUES (?, ?, 'x', ?, 1, 1, ?, 1)", [`month-test-${name}`, `month-${name}@example.test`, `Month ${name}`, owner]);
    staff[name] = signSupervisorToken({ id: made.insertId, username: `month-test-${name}`, name: `Month ${name}`, gameRoomId: 1 });
  }
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    await clean();
    conn.release();
    await db.end();
  });
  const call = async (token, path, body, method = 'POST') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method: body ? method : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const earned = async (phone) => (await getPointsSummary(phone, 1)).earned;

  // Nothing at all before the grandmaster has set the points, and nobody else can.
  assert.equal(await runMonthlyBoard(february), 0);
  assert.equal(await monthlyBoardFor(ann, 1, february), null);
  const amounts = { contributors: [1000, 500, 250], free_points: [800, 400, 0] };
  for (const token of [staff.master, signCustomerToken(ann, 1)]) {
    assert.ok([401, 403].includes((await call(token, 'supervisor/monthly-board')).status));
    assert.ok([401, 403].includes((await call(token, 'supervisor/monthly-board', amounts, 'PUT')).status));
  }
  const saved = await call(staff.grand, 'supervisor/monthly-board', amounts, 'PUT');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.settings.contributors, [1000, 500, 250]);
  // Never for a month from before he set them.
  assert.equal(await runMonthlyBoard(new Date()), 0);
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM monthly_boards WHERE game_room_id = 1'))[0][0].n, 0);

  // Ann and Bo have loaded enough; Ed's rewards are unlocked by hand later. Cy and Di have $40 and $30.
  const before = Object.fromEntries(await Promise.all(phones.map(async (phone) => [phone, await earned(phone)])));
  const runs = await Promise.all(Array.from({ length: 4 }, () => runMonthlyBoard(february)));
  assert.equal(runs.reduce((sum, count) => sum + count, 0), 4, 'however often it runs');
  await runMonthlyBoard(february);
  const plus = async (phone) => await earned(phone) - before[phone];
  assert.deepEqual([await plus(ann), await plus(bo), await plus(cy), await plus(di), await plus(ed)], [1000, 500 + 400, 250, 0, 0]);
  const forEd = await monthlyBoardFor(ed, 1, february);
  assert.deepEqual(forEd.contributors.map((row) => [row.place, row.name, row.gift, row.points]), [[1, 'Full Name 0', 1000, undefined], [2, 'Full Name 1', 500, undefined], [3, 'Full Name 2', 250, undefined]]);
  assert.deepEqual(forEd.freePoints.map((row) => [row.name, row.points, row.gift, row.own]), [['Full Name 4', 700, 800, true], ['Full Name 1', 600, 400, false], ['Full Name 0', 50, 0, false]]);
  assert.deepEqual([forEd.given, forEd.held, forEd.month], [0, 800, '2031-01']);
  assert.deepEqual(forEd.games, { won: 20, players: 1, claimed: 0 });
  assert.ok(!JSON.stringify(forEd).includes('1212555'), 'no phone numbers');
  // The $25 rule first; the gift comes by itself once it is met.
  await add('bonus_unlocks', { phone: ed, game_room_id: 1 });
  assert.equal(await runMonthlyBoard(february), 1);
  assert.equal(await plus(ed), 800);
  assert.equal((await monthlyBoardFor(ed, 1, february)).given, 800);

  // Once per player.
  assert.equal((await call(signCustomerToken(ann, 1), 'monthly-board/seen', { month: '2031-01' })).status, 200);
  assert.equal(await monthlyBoardFor(ann, 1, february), null);
  assert.ok(await monthlyBoardFor(bo, 1, february));
  // The next month starts again, without last month's gifts.
  assert.equal(await monthlyBoardFor(ann, 1, new Date('2031-03-01T08:00:00Z')), null);
});
