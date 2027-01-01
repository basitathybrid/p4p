// Many people sign up at the same moment, on a real database: only runs with BUSY_IT=1,
// NODE_ENV=test and a database named *_test that has been migrated. No text message is sent.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.BUSY_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Many sign-ups at the same moment all go through', { skip: !ready && 'needs BUSY_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'signup-busy-integration-secret';
  const db = require('./db');
  const { createSignupSession, joinGameRoom, verifySignupOtp } = require('./signupService');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const phones = Array.from({ length: 30 }, (_, index) => `12125551${String(index * 7 + 100)}`);
  const clean = async () => {
    const conn = await db.getConnection();
    try {
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const table of ['signup_sessions', 'applications', 'customers']) await conn.query('DELETE FROM ?? WHERE phone IN (?)', [table, phones]);
      await conn.query("DELETE FROM notifications WHERE event_key LIKE '%:12125551%'");
    } finally { await conn.query('SET FOREIGN_KEY_CHECKS = 1'); conn.release(); }
  };
  await clean();
  t.after(async () => { await clean(); await db.end(); });
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (78, 'Busy Room', '7777778') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  const [{ room_code: roomCode }] = await run('SELECT room_code FROM game_rooms WHERE id = 1');
  // Every result, and what went wrong, by kind.
  const together = async (work, list = phones) => {
    const results = await Promise.allSettled(list.map(work));
    const failed = results.map((result) => result.reason?.code || (result.value?.success ? '' : result.value?.code)).filter(Boolean);
    assert.deepEqual(failed, [], `${failed.length} of ${list.length} failed`);
    return results.map((result) => result.value);
  };
  let texts = 0;
  const signUp = (phone) => createSignupSession({ roomCode, name: 'Busy', phone, email: `b${phone}@example.test`, password: 'TestOnly123' }, { takeText: () => { texts += 1; return { ok: true }; } });

  const made = await together(signUp);
  assert.equal(texts, phones.length, 'a sign-up that is tried again counts as one text');
  await together((phone, index) => verifySignupOtp(phone, made[index].otpCode));
  // Turned down in the first room: one phone number can be in one game room only.
  await run("UPDATE applications SET status = 'rejected' WHERE phone IN (?)", [phones]);
  await together((phone) => joinGameRoom(phone, { roomCode: '7777778' }, 1));
  assert.equal(Number((await run('SELECT COUNT(*) AS n FROM applications WHERE phone IN (?)', [phones]))[0].n), phones.length * 2);

  // One person who taps twice: both work, and one sign-up is left.
  await clean();
  await together(signUp, Array(6).fill(phones[0]));
  assert.equal(Number((await run('SELECT COUNT(*) AS n FROM signup_sessions WHERE phone = ?', [phones[0]]))[0].n), 1);
});
