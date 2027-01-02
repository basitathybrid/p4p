const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

process.env.JWT_SECRET = 'room-features-test-secret';

const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true; // staff accounts here are all switched on
const { app } = require('./index');
const { signSupervisorToken, signBasicUserToken, signCustomerToken } = require('./auth');
const { FEATURES } = require('./roomFeatures');
// These tests are not about room membership: every player sign-in counts as a member.
require('./gameRooms').isActiveMember = async () => true;

// Room 1 (Freeplay Kingz) has everything on; room 2 has every feature switched off.
// Supervisor 9 is the platform owner (Damian's master account); supervisor 5 is not.
function fakeDatabase({ welcomeRunning = false, liveChat = false } = {}) {
  const queries = [];
  const answer = async (sql, params = []) => {
    queries.push({ sql, params });
    if (sql.includes('FROM game_room_features WHERE game_room_id = ?')) {
      return [params[0] === 2 ? FEATURES.map((feature) => ({ feature_key: feature.key, enabled: 0 })) : liveChat ? [{ feature_key: 'live_chat', enabled: 1 }] : []];
    }
    if (sql.includes('SELECT is_platform_owner FROM supervisors')) return [[{ is_platform_owner: params[0] === 9 ? 1 : 0 }]];
    if (sql.includes('FROM game_rooms room LEFT JOIN supervisors master')) {
      return [[{ id: 1, room_code: '6326749', name: 'Freeplay Kingz', is_active: 1 }, { id: 2, room_code: '7000001', name: 'Second Room', is_active: 1 }]];
    }
    if (sql.includes('FROM game_rooms WHERE id = ? FOR UPDATE')) return [[params[0] <= 2 ? { id: params[0], name: 'Second Room' } : undefined].filter(Boolean)];
    if (sql.includes('FROM tier_welcome_month WHERE game_room_id = ? AND (planned_starts_on')) return [welcomeRunning ? [{ running: 1 }] : []];
    if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) return [{ affectedRows: 1, insertId: 1 }];
    if (sql.includes('COUNT(')) return [[{ total: 0, pending: 0, count: 0, unreadCount: 0 }]];
    return [[]];
  };
  const connection = { query: answer, async beginTransaction() {}, async commit() {}, async rollback() {}, release() {} };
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

const headers = (token) => ({ ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' });

// One page of each feature, for staff and for players.
const FEATURE_PAGES = [
  ['daily_missions', 'staff', 'GET', '/api/supervisor/missions'],
  ['daily_missions', 'player', 'GET', '/api/customer/missions'],
  ['game_credit', 'staff', 'GET', '/api/game-credit/requests?status=all'],
  ['game_credit', 'player', 'GET', '/api/game-credit/me'],
  ['game_accounts', 'staff', 'GET', '/api/game-accounts/requests'],
  ['game_accounts', 'player', 'GET', '/api/game-accounts/me'],
  ['birthday_freeplay', 'staff', 'GET', '/api/birthday/freeplay'], // the ID check itself is open in every room
  ['referrals', 'staff', 'GET', '/api/referrals/manage'],
  ['referrals', 'player', 'GET', '/api/referrals/me'],
  ['game_lounge', 'staff', 'GET', '/api/lounge/reports'],
  ['game_lounge', 'player', 'GET', '/api/lounge/games/golden-dragon/messages'],
  ['promos', 'staff', 'GET', '/api/promos/manage'],
  ['promos', 'player', 'GET', '/api/promos/me'],
  ['daily_spin', 'staff', 'GET', '/api/spin/manage'],
  ['daily_spin', 'player', 'GET', '/api/spin/me'],
  ['cashback', 'staff', 'GET', '/api/cashback/manage'],
  ['cashback', 'player', 'GET', '/api/cashback/me'],
  ['community_feed', 'staff', 'GET', '/api/feed/manage/pending'],
  ['community_feed', 'player', 'GET', '/api/feed/posts'],
  ['support_chat', 'staff', 'GET', '/api/support/conversations'],
  ['support_chat', 'player', 'GET', '/api/support/unread'],
  ['welcome_month', 'staff', 'GET', '/api/supervisor/tier-welcome'],
];

test('a switched-off feature is blocked for that room only, for staff and players alike', async () => {
  const tokens = {
    1: { staff: signSupervisorToken({ id: 5, gameRoomId: 1 }), player: signCustomerToken('15550000001', 1) },
    2: { staff: signSupervisorToken({ id: 5, gameRoomId: 2 }), player: signCustomerToken('15550000002', 2) },
  };
  assert.deepEqual([...new Set(FEATURE_PAGES.map(([key]) => key))].sort(), FEATURES.map((f) => f.key).filter((key) => !['live_chat', 'group_chat', 'leaderboard', 'gorilla_show', 'free_games', 'disable_inactive', 'diamond_show', 'monthly_board', 'weekend_away'].includes(key)).sort());

  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      for (const [key, who, method, url] of FEATURE_PAGES) {
        fake.queries.length = 0;
        const off = await fetch(`${base}${url}`, { method, headers: headers(tokens[2][who]) });
        const body = await off.json();
        assert.equal(off.status, 403, `${url} for room 2's ${who}`);
        assert.equal(body.code, 'FEATURE_OFF');
        assert.equal(body.feature, key);
        // Nothing but the switch was read.
        assert.equal(fake.queries.length, 1, `${url} ran ${fake.queries.map((q) => q.sql).join(' | ')}`);

        const on = await fetch(`${base}${url}`, { method, headers: headers(tokens[1][who]) });
        assert.notEqual((await on.json()).code, 'FEATURE_OFF', `${url} is blocked in Freeplay Kingz`);
      }
    });
  } finally {
    fake.restore();
  }
});

test('the public home page follows Freeplay Kingz, and every room sees only its own switches', async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      const visitor = await (await fetch(`${base}/api/features`)).json();
      assert.equal(visitor.features.support_chat, true);
      assert.equal(visitor.platformOwner, false);

      const roomTwo = await (await fetch(`${base}/api/features`, { headers: headers(signBasicUserToken({ id: 6, gameRoomId: 2 })) })).json();
      assert.ok(Object.values(roomTwo.features).every((on) => on === false));

      const owner = await (await fetch(`${base}/api/features`, { headers: headers(signSupervisorToken({ id: 9, gameRoomId: 1 })) })).json();
      assert.equal(owner.platformOwner, true);
      // LiveChat and the gorilla wait to be switched on; everything else starts on.
      assert.ok(Object.entries(owner.features).every(([key, on]) => on === !['live_chat', 'group_chat', 'leaderboard', 'gorilla_show', 'monthly_board', 'weekend_away'].includes(key)));

      // A visitor's anonymous chat runs in Freeplay Kingz, so its switch decides.
      fake.queries.length = 0;
      await fetch(`${base}/api/support/anonymous/session`, { method: 'POST', headers: headers(), body: '{}' });
      assert.deepEqual(fake.queries[0].params, [1]);
    });
  } finally {
    fake.restore();
  }
});

test('only the platform owner can see every room and switch features', async () => {
  const owner = signSupervisorToken({ id: 9, name: 'Damian', gameRoomId: 1 });
  const otherMaster = signSupervisorToken({ id: 5, name: 'Room Master', gameRoomId: 2 });
  const staff = signBasicUserToken({ id: 6, gameRoomId: 1 });

  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      for (const token of [otherMaster, staff, null]) {
        const list = await fetch(`${base}/api/features/rooms`, { headers: headers(token) });
        assert.ok([401, 403].includes(list.status));
        const change = await fetch(`${base}/api/features/rooms/2/game_credit`, { method: 'PUT', headers: headers(token), body: '{"enabled":true}' });
        assert.ok([401, 403].includes(change.status));
      }
      assert.ok(!fake.queries.some(({ sql }) => sql.includes('INSERT INTO game_room_features')));

      const rooms = await (await fetch(`${base}/api/features/rooms`, { headers: headers(owner) })).json();
      assert.deepEqual(rooms.rooms.map((room) => [room.name, room.features.game_credit]), [['Freeplay Kingz', true], ['Second Room', false]]);
      assert.equal(rooms.catalog.length, FEATURES.length);

      for (const bad of [['/api/features/rooms/2/not_a_feature', '{"enabled":false}'], ['/api/features/rooms/2/game_credit', '{"enabled":"no"}'], ['/api/features/rooms/x/game_credit', '{"enabled":false}']]) {
        const response = await fetch(`${base}${bad[0]}`, { method: 'PUT', headers: headers(owner), body: bad[1] });
        assert.equal(response.status, 400);
      }
      // The gorilla is Freeplay Kingz's alone.
      const gorilla = (room) => fetch(`${base}/api/features/rooms/${room}/gorilla_show`, { method: 'PUT', headers: headers(owner), body: '{"enabled":true}' });
      assert.equal((await gorilla(2)).status, 400);
      assert.ok(!fake.queries.some(({ sql }) => sql.includes('INSERT INTO game_room_features')));
      assert.equal((await gorilla(1)).status, 200);
      assert.equal((await fetch(`${base}/api/features/rooms/3/game_credit`, { method: 'PUT', headers: headers(owner), body: '{"enabled":false}' })).status, 404);

      fake.queries.length = 0;
      const change = await fetch(`${base}/api/features/rooms/2/game_credit`, { method: 'PUT', headers: headers(owner), body: '{"enabled":true}' });
      assert.equal(change.status, 200);
      const insert = fake.queries.find(({ sql }) => sql.includes('INSERT INTO game_room_features'));
      assert.deepEqual(insert.params, [2, 'game_credit', 1, 9]);
      const audit = fake.queries.find(({ sql }) => sql.includes('INSERT INTO audit_logs'));
      assert.ok(audit.params.includes('room_feature_on'));
    });
  } finally {
    fake.restore();
  }
});

test('with LiveChat on, our own chat is locked for players and visitors but not for staff', async () => {
  const player = signCustomerToken('15550000001', 1);
  const staff = signBasicUserToken({ id: 6, gameRoomId: 1 });
  const locked = async (base, token, url = '/api/support/unread', method = 'GET') => {
    const response = await fetch(`${base}${url}`, { method, headers: headers(token), ...(method === 'POST' ? { body: '{}' } : {}) });
    return (await response.json()).code === 'CHAT_LOCKED';
  };
  for (const liveChat of [true, false]) {
    const fake = fakeDatabase({ liveChat });
    try {
      await withServer(async (base) => {
        assert.equal(await locked(base, player), liveChat);
        assert.equal(await locked(base, null, '/api/support/anonymous/session', 'POST'), liveChat);
        assert.equal(await locked(base, staff, '/api/support/conversations'), false);
        // The players' chat beside a game is not our support chat: it stays open.
        assert.equal(await locked(base, player, '/api/lounge/games/golden-dragon/messages'), false);
      });
    } finally {
      fake.restore();
    }
  }
});

test('Welcome Month cannot be switched off while one is running', async () => {
  const owner = signSupervisorToken({ id: 9, gameRoomId: 1 });
  const fake = fakeDatabase({ welcomeRunning: true });
  try {
    await withServer(async (base) => {
      const response = await fetch(`${base}/api/features/rooms/1/welcome_month`, { method: 'PUT', headers: headers(owner), body: '{"enabled":false}' });
      assert.equal(response.status, 409);
      assert.match((await response.json()).message, /Stop it on the Tier Configuration page first/);
      assert.ok(!fake.queries.some(({ sql }) => sql.includes('INSERT INTO game_room_features')));
    });
  } finally {
    fake.restore();
  }
});

test('timed jobs and uploads skip rooms with the feature off', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');
  assert.match(read('missionService.js'), /featureOnSql\('daily_missions\.game_room_id', 'daily_missions'\)/);
  assert.match(read('birthdayFreeplay.js'), /featureOnSql\('a\.game_room_id', 'birthday_freeplay'\)/);
  const { featureOnSql } = require('./roomFeatures');
  assert.throws(() => featureOnSql('x', 'made_up'), /Unknown feature/);
  assert.match(featureOnSql('a.game_room_id', 'game_credit'), /NOT EXISTS .* = a\.game_room_id AND .*'game_credit' AND room_feature\.enabled = 0/s);
});

test('a feature made for Freeplay Kingz is never on in another room, whatever is saved', async () => {
  const saved = async () => [[{ feature_key: 'gorilla_show', enabled: 1 }, { feature_key: 'live_chat', enabled: 1 }]];
  const module_ = require('./roomFeatures');
  const before = module_.readFeatureRows;
  module_.readFeatureRows = async () => (await saved())[0];
  try {
    assert.equal(await module_.isFeatureOn(1, 'gorilla_show'), true);
    assert.equal(await module_.isFeatureOn(2, 'gorilla_show'), false);
    assert.equal(await module_.isFeatureOn(2, 'live_chat'), true);
    // The free points games: on in Freeplay Kingz without any switch, nowhere else.
    assert.deepEqual([await module_.isFeatureOn(1, 'free_games'), await module_.isFeatureOn(2, 'free_games'), await module_.isFeatureOn(3, 'free_games')], [true, false, false]);
    assert.deepEqual([await module_.isFeatureOn(1, 'diamond_show'), await module_.isFeatureOn(2, 'diamond_show')], [true, false]);
  } finally {
    module_.readFeatureRows = before;
  }
});
