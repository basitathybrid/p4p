const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'room-memberships-test-secret';

const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true; // staff accounts here are all switched on
// Every game room has every feature switched on in these tests.
require('./roomFeatures').readFeatureRows = async () => [];
const { app } = require('./index');
const { signCustomerToken, signSupervisorToken } = require('./auth');
const { createSignupSession, pickLoginRoom, joinGameRoom } = require('./signupService');

const PHONE = '15550001111';
const ROOMS = {
  1: { id: 1, room_code: '6326749', name: 'Freeplay Kingz' },
  2: { id: 2, room_code: '7000001', name: 'Room Two' },
  3: { id: 3, room_code: '7000002', name: 'Room Three' },
};

// A small fake database: one player's login and memberships, plus every query it was asked.
function fakeDatabase({ memberships = [], account = { last_game_room_id: null, choose_room_on_login: 0 }, platformOwner = false } = {}) {
  const queries = [];
  const state = { memberships: memberships.map((row) => ({ ...row })), account: { ...account }, sessions: [] };
  const answer = async (sql, params = []) => {
    queries.push({ sql, params });
    if (sql.includes('FROM game_rooms WHERE room_code = ?')) {
      const room = Object.values(ROOMS).find((item) => item.room_code === params[0]);
      return [room ? [room] : []];
    }
    if (sql.includes('game_room_id <> ? AND status IN (?)')) {
      return [state.memberships.filter((row) => row.game_room_id !== params[1] && params[2].includes(row.status)).map(() => ({ found: 1 }))];
    }
    if (sql.includes('FROM applications a JOIN game_rooms r')) {
      return [state.memberships.map((row) => ({ ...row, name: ROOMS[row.game_room_id].name, room_code: ROOMS[row.game_room_id].room_code }))];
    }
    if (/SELECT (1 AS found FROM applications WHERE|status FROM applications WHERE phone = \? AND game_room_id = \? AND status <> 'rejected')/.test(sql)) {
      const activeOnly = sql.includes("status <> 'rejected'");
      return [state.memberships.filter((row) => row.game_room_id === params[1] && (!activeOnly || row.status !== 'rejected')).map((row) => ({ found: 1, status: row.status }))];
    }
    if (sql.includes('FROM lounge_messages m') && sql.includes('WHERE m.id = ?')) {
      return [[{ id: params[0], customer_phone: PHONE, sender_name: 'Ava', sender_tier: 'Bronze', body: 'hello', created_at: new Date() }]];
    }
    if (sql.includes('LEFT JOIN lounge_bans b ON')) {
      const row = state.memberships.find((item) => item.game_room_id === params[1]);
      return [row ? [{ name: 'Ava', status: row.status, tier: 'Bronze', banned: 0 }] : []];
    }
    if (sql.includes('SELECT last_game_room_id FROM customers')) return [[state.account]];
    if (sql.includes('SELECT password_hash FROM customers')) return [[{ password_hash: await bcrypt.hash('right-password', 4) }]];
    if (sql.includes('FROM signup_sessions WHERE phone = ? AND locked_until IS NOT NULL AND locked_until > NOW()')) return [[]];
    if (sql.includes('SELECT phone FROM signup_sessions WHERE phone = ? FOR UPDATE')) return [state.sessions.slice(0, 1)];
    if (sql.includes('INSERT INTO signup_sessions')) { state.sessions.push({ phone: params[0], game_room_id: params.at(-2) }); return [{ affectedRows: 1 }]; }
    if (sql.includes('SELECT * FROM applications WHERE phone = ? AND game_room_id = ?')) {
      const row = state.memberships.find((item) => item.game_room_id === params[1]);
      return [row ? [{ phone: PHONE, name: 'Ava', email: 'ava@example.com', profile_id: 'profile-1', facebook: '', instagram: '', telegram: '', ...row }] : []];
    }
    if (sql.includes('SELECT status FROM applications WHERE phone = ? AND game_room_id = ? FOR UPDATE')) {
      return [state.memberships.filter((item) => item.game_room_id === params[1])];
    }
    if (sql.includes('INSERT INTO applications')) {
      state.memberships.push({ game_room_id: params[1], status: 'pending_review', player_mobile_id: params[5] });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('UPDATE customers SET choose_room_on_login = 1')) { state.account.choose_room_on_login = 1; return [{ affectedRows: 1 }]; }
    if (sql.includes('UPDATE customers SET last_game_room_id = ?')) {
      state.account.last_game_room_id = params[0];
      if (sql.includes('choose_room_on_login = 0')) state.account.choose_room_on_login = 0;
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('SELECT is_platform_owner FROM supervisors')) return [[{ is_platform_owner: platformOwner ? 1 : 0 }]];
    if (sql.includes('SELECT id FROM game_rooms WHERE room_code = ? FOR UPDATE')) {
      return [Object.values(ROOMS).filter((room) => room.room_code === params[0])];
    }
    if (sql.includes('FROM supervisors WHERE LOWER(username)')) return [params.includes('takenboss') ? [{ taken: 1 }] : []];
    if (sql.includes('INSERT INTO game_rooms')) return [{ insertId: 4, affectedRows: 1 }];
    if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) return [{ affectedRows: 1, insertId: 1 }];
    if (sql.includes('COUNT(')) return [[{ total: 0, count: 0 }]];
    return [[]];
  };
  const connection = {
    query: answer,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };
  const original = { query: db.query, execute: db.execute, getConnection: db.getConnection };
  db.query = answer;
  db.execute = answer;
  db.getConnection = async () => connection;
  return { queries, state, restore: () => Object.assign(db, original) };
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

const json = (token) => ({ ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' });
const roomOf = (token) => jwt.verify(token, process.env.JWT_SECRET).gameRoomId;
const signup = (roomCode) => ({
  phone: PHONE, name: 'Ava Player', email: 'ava@example.com', password: 'long-enough', playerMobileId: 'M-111-222-333', roomCode,
});

test('sign-up needs a real game room ID, and someone who already plays elsewhere is refused', async () => {
  let fake = fakeDatabase();
  try {
    assert.equal((await createSignupSession(signup('9999999'))).code, 'INVALID_GAME_ROOM');
    assert.equal((await createSignupSession(signup(''))).code, 'INVALID_GAME_ROOM');
    const created = await createSignupSession(signup('7000001'));
    assert.equal(created.success, true);
    assert.deepEqual(created.gameRoom, { name: 'Room Two', roomCode: '7000001' });
    // The sign-up remembers which room it is for.
    assert.equal(fake.state.sessions[0].game_room_id, 2);
  } finally {
    fake.restore();
  }

  fake = fakeDatabase({ memberships: [{ game_room_id: 1, status: 'approved' }] });
  try {
    // One phone number, one game room.
    assert.equal((await createSignupSession(signup('7000001'))).code, 'ACCOUNT_EXISTS');
    // Signing up again where they already are is refused as before.
    assert.equal((await createSignupSession(signup('6326749'))).code, 'PHONE_EXISTS');
  } finally {
    fake.restore();
  }

  // Turned down everywhere: they may sign up again.
  fake = fakeDatabase({ memberships: [{ game_room_id: 1, status: 'rejected' }] });
  try {
    assert.equal((await createSignupSession(signup('6326749'))).success, true);
  } finally {
    fake.restore();
  }
});

test('sign-in opens the room used last, else the first approved room, and every sign-in asks which room to open', async () => {
  let fake = fakeDatabase({
    memberships: [{ game_room_id: 1, status: 'approved' }, { game_room_id: 2, status: 'approved' }],
    account: { last_game_room_id: 2, choose_room_on_login: 0 },
  });
  try {
    const choice = await pickLoginRoom(PHONE);
    assert.equal(choice.gameRoomId, 2);
    assert.equal(choice.needsRoomChoice, true);
  } finally {
    fake.restore();
  }

  // The last room turned them down: the approved room opens instead.
  fake = fakeDatabase({
    memberships: [{ game_room_id: 1, status: 'approved' }, { game_room_id: 2, status: 'rejected' }],
    account: { last_game_room_id: 2, choose_room_on_login: 1 },
  });
  try {
    const choice = await pickLoginRoom(PHONE);
    assert.equal(choice.gameRoomId, 1);
    // Players with a single room are asked too.
    assert.equal(choice.needsRoomChoice, true);
  } finally {
    fake.restore();
  }

  // Every room turned them down: nothing to choose, so they go straight to their status page.
  fake = fakeDatabase({ memberships: [{ game_room_id: 1, status: 'rejected' }], account: { last_game_room_id: 1, choose_room_on_login: 0 } });
  try {
    assert.equal((await pickLoginRoom(PHONE)).needsRoomChoice, false);
  } finally {
    fake.restore();
  }

  fake = fakeDatabase({
    memberships: [{ game_room_id: 1, status: 'approved' }, { game_room_id: 3, status: 'pending_review' }],
    account: { last_game_room_id: 1, choose_room_on_login: 1 },
  });
  try {
    await withServer(async (base) => {
      const response = await fetch(`${base}/api/auth/login`, {
        method: 'POST', headers: json(), body: JSON.stringify({ identifier: PHONE, password: 'right-password' }),
      });
      const body = await response.json();
      assert.equal(response.status, 200);
      assert.equal(roomOf(body.token), 1);
      assert.equal(body.needsRoomChoice, true);
      assert.deepEqual(body.gameRooms.map((room) => [room.name, room.status]), [['Freeplay Kingz', 'approved'], ['Room Three', 'pending_review']]);
      // The login counted for the room that opened.
      const login = fake.queries.find((query) => query.sql.includes('INSERT IGNORE INTO customer_login_days'));
      assert.deepEqual(login.params.slice(-1), [1]);
    });
  } finally {
    fake.restore();
  }
});

test('players switch only to their own rooms, and a switch remembers the room for next time', async () => {
  const fake = fakeDatabase({
    memberships: [{ game_room_id: 1, status: 'approved' }, { game_room_id: 2, status: 'approved' }, { game_room_id: 3, status: 'rejected' }],
    account: { last_game_room_id: 1, choose_room_on_login: 1 },
  });
  try {
    await withServer(async (base) => {
      const token = signCustomerToken(PHONE, 1);
      const notMine = await fetch(`${base}/api/customer/game-rooms/9/switch`, { method: 'POST', headers: json(token) });
      assert.equal(notMine.status, 404);
      const turnedDown = await fetch(`${base}/api/customer/game-rooms/3/switch`, { method: 'POST', headers: json(token) });
      assert.equal(turnedDown.status, 404);

      const response = await fetch(`${base}/api/customer/game-rooms/2/switch`, { method: 'POST', headers: json(token) });
      const body = await response.json();
      assert.equal(response.status, 200);
      assert.equal(roomOf(body.token), 2);
      assert.equal(fake.state.account.last_game_room_id, 2);
      assert.equal(fake.state.account.choose_room_on_login, 0);

      const list = await (await fetch(`${base}/api/customer/game-rooms`, { headers: json(body.token) })).json();
      assert.equal(list.gameRoomId, 2);
      assert.equal(list.gameRooms.length, 3);
    });
  } finally {
    fake.restore();
  }
});

test('a player sign-in opens nothing in a room the player does not belong to', async () => {
  const fake = fakeDatabase({ memberships: [{ game_room_id: 2, status: 'approved' }] });
  try {
    await withServer(async (base) => {
      const notMine = signCustomerToken(PHONE, 1);
      for (const url of ['/api/customer/session', '/api/customer/missions', '/api/lounge/games/golden-dragon/messages', '/api/game-credit/me', '/api/notifications', '/api/banners']) {
        const response = await fetch(`${base}${url}`, { headers: json(notMine) });
        assert.equal(response.status, 401, url);
        assert.equal((await response.json()).code, 'NOT_A_MEMBER', url);
      }
      const posted = await fetch(`${base}/api/lounge/games/golden-dragon/messages`, {
        method: 'POST', headers: json(notMine), body: JSON.stringify({ body: 'hello' }),
      });
      assert.equal(posted.status, 401);
      assert.ok(!fake.queries.some((query) => query.sql.includes('INSERT INTO lounge_messages')));
      // Their own room still works.
      const mine = await fetch(`${base}/api/customer/game-rooms`, { headers: json(signCustomerToken(PHONE, 2)) });
      assert.equal(mine.status, 200);
    });
  } finally {
    fake.restore();
  }
});

test('a room that turned the player down, or has not approved them yet, keeps its members-only areas closed', async () => {
  const fake = fakeDatabase({ memberships: [{ game_room_id: 1, status: 'approved' }, { game_room_id: 2, status: 'rejected' }, { game_room_id: 3, status: 'pending_review' }] });
  try {
    await withServer(async (base) => {
      const turnedDown = await fetch(`${base}/api/customer/session`, { headers: json(signCustomerToken(PHONE, 2)) });
      assert.equal(turnedDown.status, 401);
      assert.equal((await turnedDown.json()).code, 'NOT_A_MEMBER');

      const waiting = signCustomerToken(PHONE, 3);
      const lounge = await fetch(`${base}/api/lounge/games/golden-dragon/messages`, { headers: json(waiting) });
      assert.equal(lounge.status, 403);
      assert.equal((await lounge.json()).code, 'NOT_APPROVED');
      assert.ok(!fake.queries.some((query) => query.sql.includes('FROM lounge_messages') && query.params[0] === 3));

      const member = await fetch(`${base}/api/lounge/games/golden-dragon/messages`, { headers: json(signCustomerToken(PHONE, 1)) });
      assert.equal(member.status, 200);
    });
  } finally {
    fake.restore();
  }
});

test("chatting in one room's lounge never makes the player wait in another room's", async () => {
  const fake = fakeDatabase({ memberships: [{ game_room_id: 1, status: 'approved' }, { game_room_id: 2, status: 'approved' }] });
  try {
    await withServer(async (base) => {
      const send = (room) => fetch(`${base}/api/lounge/games/golden-dragon/messages`, {
        method: 'POST', headers: json(signCustomerToken(PHONE, room)), body: JSON.stringify({ body: `hello room ${room}` }),
      });
      assert.equal((await send(1)).status, 201);
      assert.equal((await send(2)).status, 201, 'a message in room 1 does not hold up room 2');
      assert.equal((await send(2)).status, 429, 'the pause still applies within a room');
    });
  } finally {
    fake.restore();
  }
});

test('a player in a game room cannot join another one', async () => {
  for (const status of ['approved', 'pending_review']) {
    const fake = fakeDatabase({ memberships: [{ game_room_id: 1, status }] });
    try {
      assert.equal((await joinGameRoom(PHONE, { roomCode: '7000001', playerMobileId: 'M-1' }, 1)).code, 'OTHER_ROOM');
      assert.equal((await joinGameRoom(PHONE, { roomCode: '6326749', playerMobileId: 'M-1' }, 1)).code, status === 'approved' ? 'ALREADY_MEMBER' : 'ALREADY_PENDING');
      assert.equal(fake.state.memberships.length, 1);
    } finally {
      fake.restore();
    }
  }
});

test('a player whom no room has joins one: it copies them, waits for that room\'s approval and tells only its staff', async () => {
  const fake = fakeDatabase({ memberships: [{ game_room_id: 1, status: 'rejected' }] });
  try {
    for (const roomCode of ['', '123', '70000011', '4040404']) assert.equal((await joinGameRoom(PHONE, { roomCode, playerMobileId: 'M-1' }, 1)).code, 'INVALID_GAME_ROOM');
    for (const roomCode of ['', '123', '4040404']) assert.equal((await createSignupSession(signup(roomCode))).code, 'INVALID_GAME_ROOM');
    assert.equal((await joinGameRoom(PHONE, { roomCode: '7000001', playerMobileId: 'x'.repeat(65) }, 1)).code, 'INVALID_PLAYER_MOBILE_ID');

    const joined = await joinGameRoom(PHONE, { roomCode: '7000001', playerMobileId: 'M-444-555-666' }, 1);
    assert.deepEqual(joined.gameRoom, { gameRoomId: 2, name: 'Room Two', roomCode: '7000001', status: 'pending_review' });
    const membership = fake.state.memberships.find((row) => row.game_room_id === 2);
    assert.equal(membership.status, 'pending_review');
    assert.equal(membership.player_mobile_id, 'M-444-555-666');
    assert.equal(fake.state.account.choose_room_on_login, 1);
    const notice = fake.queries.find((query) => query.sql.includes('FROM supervisors WHERE is_active = 1 AND (game_room_id = ? OR is_platform_owner = 1)'));
    assert.equal(notice.params.at(-1), 2);

    // Asking twice is refused while the first request waits.
    assert.equal((await joinGameRoom(PHONE, { roomCode: '7000001', playerMobileId: 'M-1' }, 1)).code, 'ALREADY_PENDING');
  } finally {
    fake.restore();
  }
});

test('only the platform owner adds game rooms, each with its own settings and master supervisor', async () => {
  const room = { name: 'Lucky Room', roomCode: '8000001', masterName: 'Lucky Boss', masterUsername: 'luckyboss', masterEmail: 'boss@lucky.test' };
  let fake = fakeDatabase({ platformOwner: false });
  try {
    await withServer(async (base) => {
      const response = await fetch(`${base}/api/features/rooms`, { method: 'POST', headers: json(signSupervisorToken({ id: 5 })), body: JSON.stringify(room) });
      assert.equal(response.status, 403);
    });
  } finally {
    fake.restore();
  }

  fake = fakeDatabase({ platformOwner: true });
  try {
    await withServer(async (base) => {
      const owner = signSupervisorToken({ id: 9, name: 'Damian' });
      const post = (body) => fetch(`${base}/api/features/rooms`, { method: 'POST', headers: json(owner), body: JSON.stringify(body) });

      // A username of digits only could be taken for a phone number at sign-in.
      assert.equal((await post({ ...room, masterUsername: '5551234567' })).status, 400);
      for (const roomCode of ['abc', '800000', '80000012']) assert.equal((await post({ ...room, roomCode })).status, 400);
      assert.equal((await post({ ...room, roomCode: '7000001' })).status, 409);
      assert.equal((await post({ ...room, masterUsername: 'takenboss' })).status, 409);

      const response = await post(room);
      const body = await response.json();
      assert.equal(response.status, 201);
      assert.equal(body.room.id, 4);
      assert.deepEqual(body.room.master, { name: 'Lucky Boss', username: 'luckyboss' });
      assert.ok(body.passwordToken.length >= 40);
      assert.ok(!JSON.stringify(body).includes('temporaryPassword'));
    });
    const inserted = (table) => fake.queries.filter((query) => query.sql.includes(`INSERT INTO ${table}`));
    assert.equal(inserted('tier_thresholds').length, 4);
    assert.ok(inserted('tier_thresholds').every((query) => query.params[0] === 4));
    assert.equal(inserted('game_credit_settings')[0].params[0], 4);
    assert.equal(inserted('site_settings')[0].params[1], 'Lucky Room');
    assert.deepEqual(inserted('tier_thresholds').map((query) => query.params[2]), [0, 500, 1000, 2000]);
    assert.equal(inserted('game_credit_settings')[0].params[1], 100);
    // Whatever gives players something waits for the room to switch it on.
    assert.deepEqual(inserted('game_room_features').map((query) => query.params[1]).sort(), ['birthday_freeplay', 'cashback', 'daily_missions', 'daily_spin', 'free_games', 'promos', 'referrals', 'welcome_month']);
    const master = inserted('supervisors')[0];
    assert.match(master.sql, /is_master, is_platform_owner, game_room_id/);
    assert.equal(master.params.at(-1), 4);
    // The password is stored only as a hash.
    assert.match(master.params[3], /^\$2[aby]\$/);
    assert.equal(inserted('audit_logs').length, 1);
  } finally {
    fake.restore();
  }
});

test('the public list of registered phone numbers is gone, and room links name their room', async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      assert.equal((await fetch(`${base}/api/signup/registered-phones`)).status, 404);
      const found = await fetch(`${base}/api/game-rooms/7000001`);
      assert.deepEqual((await found.json()).gameRoom, { name: 'Room Two', roomCode: '7000001', welcomePlanned: null, accountRequests: true });
      assert.equal((await fetch(`${base}/api/game-rooms/4040404`)).status, 404);

      // A visitor's chat from a room link goes to that room.
      const chat = await fetch(`${base}/api/support/anonymous/session`, {
        method: 'POST',
        headers: json(),
        body: JSON.stringify({ facebookName: 'Visitor', currentIssue: 'Hi', groupName: 'Group', roomCode: '7000001' }),
      });
      const { token } = await chat.json();
      assert.equal(chat.status, 201);
      assert.equal(roomOf(token), 2);
      const saved = fake.queries.find((query) => query.sql.includes('INSERT INTO support_messages'));
      assert.equal(saved.params.at(-1), 2);
    });
  } finally {
    fake.restore();
  }
});
