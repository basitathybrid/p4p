const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'game-rooms-test-secret';

const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true; // staff accounts here are all switched on
// Every game room has every feature switched on in these tests.
require('./roomFeatures').readFeatureRows = async () => [];
const { app } = require('./index');
// The supervisor in these tests is the room's master account.
require('./homeBanners').isMasterSupervisor = async () => true;
const { signSupervisorToken, signBasicUserToken, signCustomerToken } = require('./auth');
const { roomIdFromPayload } = require('./gameRooms');
const { notifySupervisors } = require('./notificationService');

// Two game rooms: Freeplay Kingz is room 1, a second client is room 2.
const ROOM_ONE_PLAYER = '15550000001';
const ROOM_TWO_PLAYER = '15550000002';
const playerRooms = { [ROOM_ONE_PLAYER]: 1, [ROOM_TWO_PLAYER]: 2 };

// Every table whose rows belong to one game room (see migration 030_game_rooms).
const ROOM_TABLES = [
  'applications', 'transactions', 'audit_logs', 'supervisors', 'basic_users',
  'daily_missions', 'home_banners', 'game_credit_options', 'game_credit_requests',
  'birthday_verifications', 'birthday_freeplay_grants', 'support_messages',
  'lounge_messages', 'feed_posts', 'feed_comments', 'tier_thresholds', 'site_settings',
  'game_credit_settings', 'tier_welcome_month',
  // Per-membership player data (see migration 032_room_memberships).
  'customer_usage', 'customer_points_ledger', 'customer_login_days', 'customer_birthdays',
  'lounge_bans', 'notifications', 'signup_sessions',
  'referral_settings', 'referral_codes', 'referrals',
];

function serverSourceFiles() {
  return fs.readdirSync(__dirname)
    .filter((name) => name.endsWith('.js') && !name.endsWith('.test.js'))
    .map((name) => path.join(__dirname, name));
}

// A fake database that records every query. It answers the "is this player in this room"
// check from playerRooms and gives every other query an empty but well-formed answer.
function recordQueries() {
  const queries = [];
  const answer = async (sql, params = []) => {
    queries.push({ sql, params });
    if (/SELECT (1 AS found FROM applications WHERE|status FROM applications WHERE phone = \? AND game_room_id = \? AND status <> 'rejected')/.test(sql)) {
      return [playerRooms[params[0]] === params[1] ? [{ found: 1, status: 'approved' }] : []];
    }
    if (sql.includes('LEFT JOIN lounge_bans b ON')) return [[{ name: 'Player', status: 'approved', tier: 'Bronze', banned: 0 }]];
    if (sql.includes('COUNT(')) return [[{ total: 0, pending: 0, count: 0, unreadCount: 0 }]];
    if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) return [{ affectedRows: 0, insertId: 0 }];
    if (sql.includes('is_active = 1')) return [[{ id: params[0], is_master: 1, full_name: 'Staff', username: 'staff' }]];
    return [[]];
  };
  const connection = {
    query: answer,
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const original = { query: db.query, getConnection: db.getConnection };
  db.query = answer;
  db.getConnection = async () => connection;
  return { queries, restore: () => Object.assign(db, original) };
}

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const auth = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

test('every sign-in carries its game room, and sign-ins from before rooms belong to Freeplay Kingz', () => {
  const read = (token) => jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(read(signSupervisorToken({ id: 5, gameRoomId: 2 })).gameRoomId, 2);
  assert.equal(read(signBasicUserToken({ id: 6, gameRoomId: 2 })).gameRoomId, 2);
  assert.equal(read(signCustomerToken(ROOM_TWO_PLAYER, 2)).gameRoomId, 2);
  assert.equal(read(signSupervisorToken({ id: 5 })).gameRoomId, 1);

  const oldToken = jwt.sign({ id: 5, role: 'supervisor' }, process.env.JWT_SECRET);
  assert.equal(roomIdFromPayload(read(oldToken)), 1);
  for (const bad of [0, -3, 'abc', 1.5, null]) assert.equal(roomIdFromPayload({ gameRoomId: bad }), 1);
});

test('every new row in a room table is written with its game room', () => {
  const missing = [];
  for (const file of serverSourceFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    const inserts = source.matchAll(/INSERT\s+(?:IGNORE\s+)?INTO\s+(\w+)\s*\(([^)]*)\)/gi);
    for (const [, table, columns] of inserts) {
      if (ROOM_TABLES.includes(table) && !columns.includes('game_room_id')) {
        missing.push(`${path.basename(file)}: ${table}`);
      }
    }
  }
  assert.deepEqual(missing, [], 'these inserts would put rows in Freeplay Kingz by default');
});

test('supervisor notices always name the room to notify', async () => {
  await assert.rejects(notifySupervisors({ title: 'x', message: 'y' }), /needs the game room/);
  const missing = [];
  for (const file of serverSourceFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/notifySupervisors\(\{([\s\S]*?)\}\);/g)) {
      if (!match[1].includes('gameRoomId')) missing.push(path.basename(file));
    }
  }
  assert.deepEqual(missing, []);
});

test("staff lists only read their own room's rows", async () => {
  const roomTwoSupervisor = signSupervisorToken({ id: 5, name: 'Room Two', gameRoomId: 2 });
  const roomTwoStaff = signBasicUserToken({ id: 6, name: 'Room Two Staff', gameRoomId: 2 });
  // Each list and the query that must be limited to room 2.
  const lists = [
    ['/api/review/applications?status=pending_review', roomTwoSupervisor, 'FROM applications WHERE game_room_id = ?'],
    ['/api/supervisor/customers', roomTwoSupervisor, 'FROM applications a'],
    ['/api/basic/customers', roomTwoStaff, 'FROM applications a'],
    ['/api/basic/summary', roomTwoStaff, 'FROM applications a'],
    ['/api/supervisor/audit-logs', roomTwoSupervisor, 'FROM audit_logs\n       WHERE game_room_id = ?'],
    ['/api/supervisor/uploads', roomTwoSupervisor, 'FROM audit_logs\n       WHERE game_room_id = ?'],
    ['/api/supervisor/transactions', roomTwoSupervisor, 'FROM transactions t'],
    ['/api/supervisor/tier-configuration', roomTwoSupervisor, 'FROM tier_thresholds'],
    ['/api/tier-thresholds', roomTwoStaff, 'FROM tier_thresholds'],
    ['/api/supervisor/missions', roomTwoSupervisor, 'FROM daily_missions'],
    ['/api/review/customers/manual-tiers', roomTwoSupervisor, 'FROM customer_usage u'],
    ['/api/game-credit/requests?status=all', roomTwoSupervisor, 'FROM game_credit_requests r'],
    ['/api/game-credit/summary', roomTwoSupervisor, 'FROM game_credit_requests'],
    ['/api/game-credit/config', roomTwoStaff, 'FROM game_credit_options'],
    ['/api/birthday/verifications', roomTwoStaff, 'FROM birthday_verifications v'],
    ['/api/birthday/freeplay', roomTwoStaff, 'FROM birthday_freeplay_grants g'],
    ['/api/birthday/birthdays', roomTwoStaff, 'FROM customer_birthdays b'],
    ['/api/lounge/reports', roomTwoSupervisor, 'FROM lounge_reports r'],
    ['/api/lounge/reports', roomTwoSupervisor, 'FROM lounge_bans b'],
    ['/api/support/conversations', roomTwoStaff, 'FROM support_messages m'],
    ['/api/support/unread', roomTwoStaff, 'COUNT(*) AS unreadCount'],
    ['/api/feed/manage/pending', roomTwoSupervisor, "FROM feed_posts p WHERE p.game_room_id = ? AND p.status = 'pending'"],
    ['/api/feed/manage/summary', roomTwoSupervisor, 'FROM feed_reports r'],
    ['/api/feed/manage/comments', roomTwoSupervisor, 'FROM feed_comments c'],
    ['/api/banners/manage', roomTwoSupervisor, 'FROM home_banners'],
    ['/api/banners/manage', roomTwoSupervisor, 'FROM site_settings'],
    ['/api/supervisor/tier-welcome', roomTwoSupervisor, 'FROM tier_welcome_month WHERE game_room_id = ?'],
  ];

  const fake = recordQueries();
  try {
    await withServer(async (base) => {
      for (const [url, token, marker] of lists) {
        fake.queries.length = 0;
        const response = await fetch(`${base}${url}`, { headers: auth(token) });
        assert.equal(response.status, 200, `${url} answered ${response.status}`);
        const query = fake.queries.find(({ sql }) => sql.includes(marker));
        assert.ok(query, `${url}: no query matching ${marker}`);
        // `IN (?)`: lists that can show more rooms to who may see them; a room's own staff ask for one.
        assert.match(query.sql, /game_room_id\)? (= \?|IN \(\?\))/, `${url} is not limited to a room`);
        const params = query.params.flat();
        assert.ok(params.includes(2), `${url} did not ask for room 2: ${JSON.stringify(params)}`);
        assert.ok(!params.includes(1), `${url} asked for room 1 too`);
      }
    });
  } finally {
    fake.restore();
  }
});

test("staff cannot open or change another room's player", async () => {
  const roomTwoSupervisor = signSupervisorToken({ id: 5, name: 'Room Two', gameRoomId: 2 });
  const roomTwoStaff = signBasicUserToken({ id: 6, name: 'Room Two Staff', gameRoomId: 2 });
  const requests = (phone) => [
    ['GET', `/api/internal/customers/${phone}/profile`, roomTwoStaff],
    ['PATCH', `/api/internal/customers/${phone}/status`, roomTwoStaff, { status: 'rejected' }],
    ['GET', `/api/review/applications/${phone}`, roomTwoSupervisor],
    ['PATCH', `/api/review/applications/${phone}`, roomTwoStaff, { name: 'Changed' }],
    ['POST', `/api/review/applications/${phone}/decision`, roomTwoSupervisor, { decision: 'approved' }],
    ['POST', `/api/review/customers/${phone}/tier`, roomTwoSupervisor, { tier: 'Bronze' }],
    ['POST', `/api/review/customers/${phone}/tier/revert`, roomTwoSupervisor],
    ['GET', `/api/supervisor/customers/${phone}/mission-rewards`, roomTwoSupervisor],
  ];

  const fake = recordQueries();
  try {
    await withServer(async (base) => {
      for (const [method, url, token, body] of requests(ROOM_ONE_PLAYER)) {
        fake.queries.length = 0;
        const response = await fetch(`${base}${url}`, { method, headers: auth(token), body: body && JSON.stringify(body) });
        assert.equal(response.status, 404, `${method} ${url} should not find a Freeplay Kingz player from room 2`);
        // The room check is the only thing that ran: nothing about the player was read or changed.
        assert.equal(fake.queries.length, 1, `${method} ${url} ran ${fake.queries.map((q) => q.sql).join(' | ')}`);
      }
      // The same staff do reach their own room's player (the route then runs as before).
      for (const [method, url, token, body] of requests(ROOM_TWO_PLAYER)) {
        fake.queries.length = 0;
        await fetch(`${base}${url}`, { method, headers: auth(token), body: body && JSON.stringify(body) });
        assert.ok(fake.queries.length > 1, `${method} ${url} stopped at the room check for the room's own player`);
      }
    });
  } finally {
    fake.restore();
  }
});

test("a room's staff cannot act on another room's requests, IDs, posts or chats", async () => {
  const roomTwoSupervisor = signSupervisorToken({ id: 5, name: 'Room Two', gameRoomId: 2 });
  const actions = [
    ['POST', '/api/game-credit/requests/7/complete', 'FROM game_credit_requests WHERE id = ? AND game_room_id = ?'],
    ['POST', '/api/birthday/verifications/7/approve', 'v.game_room_id = ?', { usId: true, nameMatches: true, dobMatches: true }],
    ['GET', '/api/birthday/verifications/7/image', 'game_room_id = ?'],
    ['POST', '/api/birthday/freeplay/7/give', 'g.game_room_id = ?', { amount: 10 }],
    ['POST', '/api/lounge/reports/7/resolve', 'FROM lounge_messages WHERE id = ? AND game_room_id = ?', { action: 'remove' }],
    ['POST', '/api/feed/manage/posts/7/approve', 'FROM feed_posts WHERE id = ? AND game_room_id = ?'],
    ['DELETE', '/api/feed/posts/7', 'p.game_room_id = ?'],
    ['PUT', '/api/supervisor/missions/7', 'FROM daily_missions WHERE id = ? AND game_room_id = ?',
      { title: 'Play', missionType: 'Transaction Count', target: 1, rewardPoints: 5, status: 'Active' }],
    ['DELETE', '/api/banners/manage/7', 'DELETE FROM home_banners WHERE id = ? AND game_room_id = ?'],
    ['GET', `/api/support/conversations/${ROOM_ONE_PLAYER}/messages`, 'FROM applications WHERE phone = ? AND game_room_id = ?'],
  ];

  const fake = recordQueries();
  try {
    await withServer(async (base) => {
      for (const [method, url, marker, body] of actions) {
        fake.queries.length = 0;
        const response = await fetch(`${base}${url}`, { method, headers: auth(roomTwoSupervisor), body: body && JSON.stringify(body) });
        assert.ok([404, 409].includes(response.status) || (url.includes('/missions/') && response.status === 404),
          `${method} ${url} answered ${response.status}`);
        const query = fake.queries.find(({ sql }) => sql.includes(marker));
        assert.ok(query, `${method} ${url}: no query matching ${marker}`);
        assert.ok(query.params.includes(2), `${method} ${url} did not look in room 2`);
        assert.ok(!fake.queries.some(({ sql }) => /^\s*(UPDATE|DELETE FROM (?!home_banners))/i.test(sql)),
          `${method} ${url} changed something in another room`);
      }
    });
  } finally {
    fake.restore();
  }
});

test("players only see their own room's missions, banners, lounge and feed", async () => {
  const roomTwoPlayer = signCustomerToken(ROOM_TWO_PLAYER, 2);
  const lists = [
    ['/api/customer/missions', "FROM daily_missions WHERE game_room_id = ? AND status = 'Active'"],
    ['/api/banners', 'FROM home_banners WHERE game_room_id = ?'],
    ['/api/lounge/games/golden-dragon/messages', 'FROM lounge_messages'],
    ['/api/game-credit/me', 'FROM game_credit_options WHERE game_room_id = ?'],
  ];
  const fake = recordQueries();
  try {
    await withServer(async (base) => {
      for (const [url, marker] of lists) {
        fake.queries.length = 0;
        await fetch(`${base}${url}`, { headers: auth(roomTwoPlayer) });
        const query = fake.queries.find(({ sql }) => sql.includes(marker));
        assert.ok(query, `${url}: no query matching ${marker}`);
        assert.ok(query.params.includes(2), `${url} did not ask for room 2: ${JSON.stringify(query.params)}`);
      }
      // The feed checks the player belongs to the room before showing anything.
      fake.queries.length = 0;
      const feed = await fetch(`${base}/api/feed/posts`, { headers: auth(roomTwoPlayer) });
      assert.equal(feed.status, 403);
      assert.deepEqual(fake.queries[0].params, [ROOM_TWO_PLAYER, 2]);
    });
  } finally {
    fake.restore();
  }
});
