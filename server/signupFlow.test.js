process.env.NODE_ENV = 'test';
process.env.DB_NAME = 'p4p_test';

// Freeplay Kingz, the room the migrations create; sign-up needs the room the player joins.
const ROOM_CODE = '6326749';
const ROOM_ID = 1;

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./db');
const {
  createSignupSession,
  verifySignupOtp,
  normalizePhone,
  getApplication,
  updateApplication,
  decideApplication,
  listApplications,
  loginCustomer,
  resetSignupState,
} = require('./signupService');

test.after(async () => {
  await resetSignupState();
  await db.end();
});

test.beforeEach(async () => {
  await resetSignupState();
});

test('normalizePhone strips non-digits and keeps a valid E.164-like number', () => {
  assert.equal(normalizePhone('+1 (415) 555-0133'), '14155550133');
  assert.equal(normalizePhone('4155550133'), '14155550133');
});

test('normalizePhone treats numbers with and without the US country code as the same number', () => {
  assert.equal(normalizePhone('4155550133'), normalizePhone('14155550133'));
  assert.equal(normalizePhone('4155550133'), normalizePhone('+14155550133'));
});

test('createSignupSession requires a player mobile ID', async () => {
  const result = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Ava Johnson',
    phone: '+14155550133',
    email: 'ava@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'x'.repeat(65),
  });

  assert.equal(result.success, false);
  assert.equal(result.code, 'INVALID_PLAYER_MOBILE_ID');
});

test('createSignupSession accepts an optional numeric player ID', async () => {
  const result = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'No Player ID',
    phone: '+14155550144',
    email: 'numeric@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-0144',
    playerId: '123456',
  });

  assert.equal(result.success, true);
});

test('createSignupSession rejects a non-numeric player ID', async () => {
  const result = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Invalid Player ID',
    phone: '+14155550145',
    email: 'invalid@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-0145',
    playerId: 'ABC123',
  });

  assert.equal(result.success, false);
  assert.equal(result.code, 'INVALID_PLAYER_ID');
});

test('createSignupSession stores a six digit OTP, and an unfinished sign-up is replaced by a new one', async () => {
  const first = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Ava Johnson',
    phone: '+14155550133',
    email: 'ava@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-120-777-872',
  });

  assert.equal(first.success, true);
  assert.match(String(first.otpCode), /^[0-9]{6}$/);

  const second = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Another User',
    phone: '+14155550133',
    email: 'other@example.com',
    password: 'AnotherSecret1',
    playerMobileId: 'M-999',
  });

  assert.equal(second.success, true);
  assert.notEqual(second.signupKey, first.signupKey);
  assert.equal((await verifySignupOtp('+14155550133', second.otpCode)).success, true);

  // Once the code was right the number has an account.
  const third = await createSignupSession({
    roomCode: ROOM_CODE, name: 'Third User', phone: '+14155550133', email: 'third@example.com', password: 'ThirdSecret1',
  });
  assert.equal(third.code, 'PHONE_EXISTS');
});

test('verifySignupOtp increments attempts and locks after three invalid attempts', async () => {
  await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Mia Thompson',
    phone: '+13105550199',
    email: 'mia@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-310',
  });

  const wrong1 = await verifySignupOtp('+13105550199', '000000');
  assert.equal(wrong1.success, false);
  assert.equal(wrong1.attempts, 1);

  const wrong2 = await verifySignupOtp('+13105550199', '111111');
  assert.equal(wrong2.success, false);
  assert.equal(wrong2.attempts, 2);

  const wrong3 = await verifySignupOtp('+13105550199', '222222');
  assert.equal(wrong3.success, false);
  assert.equal(wrong3.locked, true);
  assert.equal(wrong3.attempts, 3);
});

test('expired OTP lockout allows a full signup restart with a new OTP', async () => {
  const phone = '+13105550124';
  const created = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Locked Customer',
    phone,
    email: 'locked@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-0124',
  });

  await verifySignupOtp(phone, '000000');
  await verifySignupOtp(phone, '111111');
  const locked = await verifySignupOtp(phone, '222222');
  assert.equal(locked.locked, true);

  await db.query('UPDATE signup_sessions SET locked_until = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE phone = ?', [normalizePhone(phone)]);

  const restarted = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Locked Customer Updated',
    phone,
    email: 'locked.updated@example.com',
    password: 'UpdatedSecret1',
    playerMobileId: 'M-0124-UPDATED',
  });

  assert.equal(restarted.success, true);
  assert.notEqual(restarted.otpCode, created.otpCode);
});

test('login with a locked signup phone returns the active lockout', async () => {
  const phone = '+13105550125';
  await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Login Locked Customer',
    phone,
    email: 'login.locked@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-0125',
  });

  await verifySignupOtp(phone, '000000');
  await verifySignupOtp(phone, '111111');
  await verifySignupOtp(phone, '222222');

  const result = await loginCustomer(phone, 'SuperSecret1');

  assert.equal(result.success, false);
  assert.equal(result.code, 'SIGNUP_LOCKED');
  assert.ok(result.retryAfterSeconds > 0);
});

test('signup request with a locked phone returns the waiting state', async () => {
  const phone = '+13105550126';
  await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Signup Locked Customer',
    phone,
    email: 'signup.locked@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-0126',
  });

  await verifySignupOtp(phone, '000000');
  await verifySignupOtp(phone, '111111');
  await verifySignupOtp(phone, '222222');

  const result = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Signup Locked Customer Retry',
    phone,
    email: 'signup.locked.retry@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-0126-RETRY',
  });

  assert.equal(result.success, false);
  assert.equal(result.code, 'SIGNUP_LOCKED');
  assert.ok(result.retryAfterSeconds > 0);
});

test('verified signup enters pending review and can be edited only before decision', async () => {
  const created = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Taylor Reed',
    phone: '+12125550188',
    email: 'taylor@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-1',
    playerId: '1001',
    facebook: 'fb.com/taylor',
    instagram: '@taylor',
    telegram: '@taylor_tg',
  });

  const verified = await verifySignupOtp('+12125550188', created.otpCode);
  assert.equal(verified.success, true);
  assert.equal(verified.status, 'pending_review');

  // The sign-up moment is kept in UTC; rewards only count deposits from then on.
  const [[signedUp]] = await db.query(
    'SELECT ABS(TIMESTAMPDIFF(SECOND, signed_up_at_utc, UTC_TIMESTAMP())) AS seconds FROM applications WHERE phone = ? AND game_room_id = ?',
    ['12125550188', ROOM_ID],
  );
  assert.ok(Number(signedUp.seconds) < 60, `signed_up_at_utc is now in UTC (${signedUp.seconds}s off)`);

  const pending = await listApplications('pending_review', ROOM_ID);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].phone, '12125550188');
  assert.equal(String(pending[0].playerId), '1001');

  const updated = await updateApplication('+12125550188', ROOM_ID, {
    name: 'Taylor Reed Jr.',
    instagram: '@updatedtaylor',
  });

  assert.equal(updated.success, true);
  assert.equal(updated.application.name, 'Taylor Reed Jr.');
  assert.equal(updated.application.instagram, '@updatedtaylor');

  const decided = await decideApplication('+12125550188', ROOM_ID, 'approved', 'Maria Rodriguez');
  assert.equal(decided.success, true);
  assert.equal(decided.application.status, 'approved');
  assert.equal(decided.application.review.reviewer, 'Maria Rodriguez');

  // An approved player can still update their profile; a rejected one cannot (below).
  const afterApprovalEdit = await updateApplication('+12125550188', ROOM_ID, {
    name: 'Taylor Updated',
  });
  assert.equal(afterApprovalEdit.success, true);
  assert.equal(afterApprovalEdit.application.name, 'Taylor Updated');
});

test('rejected profile can resubmit with same phone and reuses the existing profile', async () => {
  const first = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Drew Parker',
    phone: '+16465550102',
    email: 'drew@example.com',
    password: 'SuperSecret1',
    playerMobileId: 'M-646',
  });

  const firstVerified = await verifySignupOtp('+16465550102', first.otpCode);
  const rejected = await decideApplication('+16465550102', ROOM_ID, 'rejected', 'Supervisor A');

  assert.equal(firstVerified.success, true);
  assert.equal(rejected.success, true);
  assert.equal(rejected.application.status, 'rejected');
  const afterRejectionEdit = await updateApplication('+16465550102', ROOM_ID, { name: 'Should Fail' });
  assert.equal(afterRejectionEdit.success, false);
  assert.equal(afterRejectionEdit.code, 'REVIEW_CLOSED');

  const resubmitted = await createSignupSession({
    roomCode: ROOM_CODE,
    name: 'Drew Parker Updated',
    phone: '+16465550102',
    email: 'drew.updated@example.com',
    password: 'UpdatedSecret1',
    playerMobileId: 'M-646-UPDATED',
    telegram: '@drew_new',
  });

  assert.equal(resubmitted.success, true);

  const secondVerified = await verifySignupOtp('+16465550102', resubmitted.otpCode);
  assert.equal(secondVerified.success, true);
  assert.equal(secondVerified.application.status, 'pending_review');
  assert.equal(secondVerified.application.name, 'Drew Parker Updated');
  assert.equal(secondVerified.application.email, 'drew.updated@example.com');
  assert.equal(secondVerified.application.telegram, '@drew_new');

  const application = await getApplication('+16465550102', ROOM_ID);
  assert.equal(application.status, 'pending_review');
  assert.equal(application.review, null);
  assert.equal(application.profileId, rejected.application.profileId);
});
