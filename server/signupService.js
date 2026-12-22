const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./db');
const { notifySignupPending } = require('./notificationService');
const { findRoomByCode, listMemberships } = require('./gameRooms');
const { flagPlayerForPayfeRewards } = require('./payfeRewards');
const referrals = require('./referrals');

const MAX_ATTEMPTS = 3;
const MIN_PASSWORD_LENGTH = 8;
const SESSION_TTL_SECONDS = 30 * 60;
const LOCKOUT_SECONDS = 30 * 60;
const TWILIO_VERIFIED_OTP = 'TWILIO';

function normalizePhone(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  // Always store with the US country code so "5551234567" and "15551234567"/"+15551234567" resolve to one number
  return digits.length === 10 ? `1${digits}` : digits;
}

function isValidUsPhone(phone) {
  return /^(\+?1)?\d{10}$/.test(String(phone || '').trim());
}

function generateOtpCode() {
  return String(Math.floor(100000 + Math.random() * 900000)).padStart(6, '0');
}

function mapApplicationRow(row) {
  if (!row) return null;

  return {
    profileId: row.profile_id,
    gameRoomId: row.game_room_id == null ? null : Number(row.game_room_id),
    phone: row.phone,
    name: row.name,
    email: row.email,
    playerMobileId: row.player_mobile_id,
    playerId: row.player_id,
    facebook: row.facebook,
    instagram: row.instagram,
    telegram: row.telegram,
    status: row.status,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : null,
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).getTime() : null,
    review: row.review_decision
      ? { decision: row.review_decision, reviewer: row.review_reviewer }
      : null,
  };
}

// One membership: the player's application in one game room.
async function getApplication(phone, gameRoomId, conn = db) {
  if (!gameRoomId) throw new Error('getApplication needs the game room.');
  const normalizedPhone = normalizePhone(phone);
  const [rows] = await conn.query(
    'SELECT * FROM applications WHERE phone = ? AND game_room_id = ?',
    [normalizedPhone, gameRoomId],
  );
  return mapApplicationRow(rows[0]);
}

// Only the applications of one game room: staff never see another room's players.
async function listApplications(status, gameRoomId) {
  const [rows] = status
    ? await db.query('SELECT * FROM applications WHERE game_room_id = ? AND status = ? ORDER BY submitted_at DESC', [gameRoomId, status])
    : await db.query('SELECT * FROM applications WHERE game_room_id = ? ORDER BY submitted_at DESC', [gameRoomId]);

  return rows.map(mapApplicationRow);
}

// The room a player opens when they sign in: the room they used last if they still belong
// to it, else their first approved room, else their latest membership. needsRoomChoice is
// set once after they join another room, so they can pick which room to open.
async function pickLoginRoom(phone, conn = db) {
  const [[account]] = await conn.query(
    'SELECT last_game_room_id, choose_room_on_login FROM customers WHERE phone = ?',
    [phone],
  );
  const memberships = await listMemberships(phone, conn);
  if (!memberships.length) return { gameRoomId: null, memberships, needsRoomChoice: false };
  const usable = memberships.filter((room) => room.status !== 'rejected');
  const last = memberships.find((room) => room.gameRoomId === Number(account?.last_game_room_id));
  const chosen = (last && last.status !== 'rejected' ? last : null)
    || usable.find((room) => room.status === 'approved')
    || usable[usable.length - 1]
    || memberships[memberships.length - 1];
  return {
    gameRoomId: chosen.gameRoomId,
    memberships,
    needsRoomChoice: Boolean(Number(account?.choose_room_on_login)) && usable.length > 1,
  };
}

async function loginCustomer(phone, password) {
  const normalizedPhone = normalizePhone(phone);

  if (!normalizedPhone || !password) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  const [lockedSessions] = await db.query(
    'SELECT GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), locked_until)) AS retry_after_seconds FROM signup_sessions WHERE phone = ? AND locked_until IS NOT NULL AND locked_until > NOW()',
    [normalizedPhone]
  );

  if (lockedSessions[0]) {
    return {
      success: false,
      code: 'SIGNUP_LOCKED',
      retryAfterSeconds: lockedSessions[0].retry_after_seconds,
    };
  }

  const [rows] = await db.query('SELECT password_hash FROM customers WHERE phone = ?', [normalizedPhone]);

  if (!rows[0]) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  const passwordMatches = await bcrypt.compare(String(password), rows[0].password_hash);

  if (!passwordMatches) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  return { success: true, phone: normalizedPhone };
}

async function createCustomerPasswordReset(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();

  if (!normalizedEmail) {
    return { success: false, code: 'INVALID_EMAIL' };
  }

  // A player has one password for all their game rooms, but each room's staff can edit the
  // email on their own room's copy of the player. So the email must be the player's in every
  // room they belong to: one room's staff can never point another room's account at an email
  // of their choosing and take it over with a reset.
  const [rows] = await db.query(
    `SELECT customers.phone, applications.name, applications.email
     FROM customers
     INNER JOIN applications ON applications.phone = customers.phone
     WHERE LOWER(applications.email) = ? AND applications.status <> 'rejected'
       AND NOT EXISTS (
         SELECT 1 FROM applications other
         WHERE other.phone = customers.phone AND other.status <> 'rejected'
           AND (other.email IS NULL OR LOWER(other.email) <> ?)
       )
     ORDER BY applications.game_room_id
     LIMIT 1`,
    [normalizedEmail, normalizedEmail]
  );

  if (!rows[0]) {
    return { success: false, code: 'NOT_FOUND' };
  }

  return {
    success: true,
    phone: rows[0].phone,
    name: rows[0].name,
    email: rows[0].email,
    temporaryPassword: crypto.randomBytes(18).toString('base64url'),
  };
}

async function updateCustomerPassword(phone, password) {
  const passwordHash = await bcrypt.hash(String(password), 10);
  await db.query('UPDATE customers SET password_hash = ? WHERE phone = ?', [passwordHash, normalizePhone(phone)]);
}

async function createSignupSession(payload) {
  if (!isValidUsPhone(payload.phone)) {
    return { success: false, code: 'INVALID_PHONE' };
  }

  const phone = normalizePhone(payload.phone);

  if (!phone) {
    return { success: false, code: 'INVALID_PHONE' };
  }

  const [lockedSessions] = await db.query(
    'SELECT GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), locked_until)) AS retry_after_seconds FROM signup_sessions WHERE phone = ? AND locked_until IS NOT NULL AND locked_until > NOW()',
    [phone]
  );

  if (lockedSessions[0]) {
    return {
      success: false,
      code: 'SIGNUP_LOCKED',
      retryAfterSeconds: lockedSessions[0].retry_after_seconds,
    };
  }

  if (!/^[A-Za-z][A-Za-z '.-]*$/.test(String(payload.name || '').trim())) {
    return { success: false, code: 'INVALID_NAME' };
  }

  if (!String(payload.playerMobileId || '').trim()) {
    return { success: false, code: 'INVALID_PLAYER_MOBILE_ID' };
  }

  const playerId = payload.playerId == null ? '' : String(payload.playerId).trim();
  if (playerId && !/^\d+$/.test(playerId)) {
    return { success: false, code: 'INVALID_PLAYER_ID' };
  }

  if (!payload.password || String(payload.password).length < MIN_PASSWORD_LENGTH) {
    return { success: false, code: 'INVALID_PASSWORD' };
  }

  // The game room the player is joining: from their room link or typed on the form.
  const room = await findRoomByCode(payload.roomCode);
  if (!room) {
    return { success: false, code: 'INVALID_GAME_ROOM' };
  }

  // Optional: the code of the friend who invited them, for the same game room.
  let referralCode = null;
  if (String(payload.referralCode || '').trim()) {
    const referral = await referrals.findCode(payload.referralCode);
    if (!referral || referral.gameRoomId !== room.id) return { success: false, code: 'INVALID_REFERRAL_CODE' };
    referralCode = referral.code;
  }

  const otpCode = generateOtpCode();
  const passwordHash = await bcrypt.hash(String(payload.password), 10);
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();
    // A finished lockout is forgotten.
    await conn.query('DELETE FROM signup_sessions WHERE phone = ? AND locked_until IS NOT NULL AND locked_until <= NOW()', [phone]);
    const [[session]] = await conn.query('SELECT phone FROM signup_sessions WHERE phone = ? FOR UPDATE', [phone]);
    const memberships = await listMemberships(phone, conn);
    const inThisRoom = memberships.find((membership) => membership.gameRoomId === room.id);
    const activeElsewhere = memberships.some((membership) => membership.gameRoomId !== room.id && membership.status !== 'rejected');

    let code = 'OK';
    if ((inThisRoom && inThisRoom.status !== 'rejected') || session) code = 'PHONE_EXISTS';
    // One login per phone: someone who already plays in another room signs in and joins
    // this room from inside the app instead of making a second account.
    else if (activeElsewhere) code = 'ACCOUNT_EXISTS';

    if (code !== 'OK') {
      await conn.rollback();
      return { success: false, code, gameRoom: { name: room.name, roomCode: room.roomCode } };
    }

    await conn.query(
      `INSERT INTO signup_sessions (
         phone, profile_id, name, email, player_mobile_id, player_id,
         facebook, instagram, telegram, password_hash, otp_code, otp_created_at,
         attempts, locked_until, status, referral_code, game_room_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), 0, NULL, 'otp_pending', ?, ?)`,
      [
        phone, `profile-${phone}`, payload.name || '', payload.email || '', payload.playerMobileId || '', playerId || null,
        payload.facebook || '', payload.instagram || '', payload.telegram || '', passwordHash, otpCode, referralCode, room.id,
      ],
    );
    await conn.commit();

    return {
      success: true,
      phone,
      otpCode,
      expiresInMinutes: 30,
      sessionId: phone,
      gameRoom: { name: room.name, roomCode: room.roomCode },
    };
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

async function verifySignupOtp(phone, otpCode, twilioVerified = false) {
  const normalizedPhone = normalizePhone(phone);
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();
    const [[session]] = await conn.query(
      `SELECT *, TIMESTAMPDIFF(SECOND, otp_created_at, NOW()) AS age_seconds,
              locked_until IS NOT NULL AND NOW() < locked_until AS is_locked,
              GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), locked_until)) AS retry_after_seconds
       FROM signup_sessions WHERE phone = ? FOR UPDATE`,
      [normalizedPhone],
    );
    const fail = async (result) => {
      await conn.commit();
      return { success: false, attempts: 0, locked: false, retryAfterSeconds: 0, ...result };
    };

    if (!session) return fail({ code: 'NO_SESSION' });
    const attempts = Number(session.attempts) || 0;
    if (Number(session.is_locked)) {
      return fail({ code: 'LOCKED', attempts, locked: true, retryAfterSeconds: Number(session.retry_after_seconds) || 0 });
    }
    if (Number(session.age_seconds) > SESSION_TTL_SECONDS) {
      await conn.query('DELETE FROM signup_sessions WHERE phone = ?', [normalizedPhone]);
      return fail({ code: 'OTP_EXPIRED', attempts });
    }
    if (!twilioVerified && String(session.otp_code) !== String(otpCode ?? '')) {
      const nextAttempts = attempts + 1;
      if (nextAttempts >= MAX_ATTEMPTS) {
        await conn.query(
          "UPDATE signup_sessions SET attempts = ?, locked_until = DATE_ADD(NOW(), INTERVAL ? SECOND), status = 'locked' WHERE phone = ?",
          [nextAttempts, LOCKOUT_SECONDS, normalizedPhone],
        );
        return fail({ code: 'OTP_INVALID', attempts: nextAttempts, locked: true, retryAfterSeconds: LOCKOUT_SECONDS });
      }
      await conn.query('UPDATE signup_sessions SET attempts = ? WHERE phone = ?', [nextAttempts, normalizedPhone]);
      return fail({ code: 'OTP_INVALID', attempts: nextAttempts });
    }

    const gameRoomId = Number(session.game_room_id);
    // The login first (one per phone), then the membership in the room they signed up to.
    await conn.query(
      `INSERT INTO customers (phone, password_hash, last_game_room_id, choose_room_on_login)
       VALUES (?, ?, ?, 0)
       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash),
         last_game_room_id = VALUES(last_game_room_id), choose_room_on_login = 0`,
      [normalizedPhone, session.password_hash, gameRoomId],
    );
    await conn.query(
      `INSERT INTO applications (
         phone, game_room_id, profile_id, name, email, player_mobile_id, player_id,
         facebook, instagram, telegram, status, submitted_at, signed_up_at_utc, reviewed_at, review_decision, review_reviewer
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', NOW(), UTC_TIMESTAMP(), NULL, NULL, NULL)
       ON DUPLICATE KEY UPDATE
         profile_id = VALUES(profile_id), name = VALUES(name), email = VALUES(email),
         player_mobile_id = VALUES(player_mobile_id), player_id = VALUES(player_id), facebook = VALUES(facebook),
         instagram = VALUES(instagram), telegram = VALUES(telegram),
         status = 'pending_review', submitted_at = NOW(), signed_up_at_utc = UTC_TIMESTAMP(),
         reviewed_at = NULL, review_decision = NULL, review_reviewer = NULL`,
      [
        normalizedPhone, gameRoomId, session.profile_id, session.name, session.email, session.player_mobile_id,
        session.player_id, session.facebook, session.instagram, session.telegram,
      ],
    );
    await conn.query('DELETE FROM signup_sessions WHERE phone = ?', [normalizedPhone]);
    if (session.referral_code) {
      await referrals.recordReferral(conn, { code: session.referral_code, friendPhone: normalizedPhone, gameRoomId });
    }

    await notifySignupPending(conn, normalizedPhone, gameRoomId);
    const application = await getApplication(normalizedPhone, gameRoomId, conn);
    await conn.commit();

    return {
      success: true,
      phone: normalizedPhone,
      status: 'pending_review',
      attempts,
      application,
    };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

// A player already signed in asks to join another game room. The room's staff approve it
// like a sign-up. Their name, email and socials are copied from their current membership.
async function joinGameRoom(phone, { roomCode, playerId, playerMobileId }, fromRoomId) {
  const normalizedPhone = normalizePhone(phone);
  const room = await findRoomByCode(roomCode);
  if (!room) return { success: false, code: 'INVALID_GAME_ROOM' };

  const mobileId = String(playerMobileId || '').trim();
  if (!mobileId || mobileId.length > 64) return { success: false, code: 'INVALID_PLAYER_MOBILE_ID' };
  const numericPlayerId = playerId == null ? '' : String(playerId).trim();
  if (numericPlayerId && !/^\d{1,19}$/.test(numericPlayerId)) return { success: false, code: 'INVALID_PLAYER_ID' };

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[current]] = await conn.query(
      'SELECT * FROM applications WHERE phone = ? AND game_room_id = ? FOR UPDATE',
      [normalizedPhone, fromRoomId],
    );
    if (!current) {
      await conn.rollback();
      return { success: false, code: 'NOT_FOUND' };
    }
    const [[existing]] = await conn.query(
      'SELECT status FROM applications WHERE phone = ? AND game_room_id = ? FOR UPDATE',
      [normalizedPhone, room.id],
    );
    if (existing && existing.status !== 'rejected') {
      await conn.rollback();
      return { success: false, code: existing.status === 'approved' ? 'ALREADY_MEMBER' : 'ALREADY_PENDING', gameRoom: room };
    }
    await conn.query(
      `INSERT INTO applications (
         phone, game_room_id, profile_id, name, email, player_mobile_id, player_id,
         facebook, instagram, telegram, status, submitted_at, signed_up_at_utc, reviewed_at, review_decision, review_reviewer
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', NOW(), UTC_TIMESTAMP(), NULL, NULL, NULL)
       ON DUPLICATE KEY UPDATE
         player_mobile_id = VALUES(player_mobile_id), player_id = VALUES(player_id),
         status = 'pending_review', submitted_at = NOW(), signed_up_at_utc = UTC_TIMESTAMP(),
         reviewed_at = NULL, review_decision = NULL, review_reviewer = NULL`,
      [
        normalizedPhone, room.id, current.profile_id, current.name, current.email, mobileId, numericPlayerId || null,
        current.facebook, current.instagram, current.telegram,
      ],
    );
    // Next sign-in asks once which room to open.
    await conn.query('UPDATE customers SET choose_room_on_login = 1 WHERE phone = ?', [normalizedPhone]);
    await notifySignupPending(conn, normalizedPhone, room.id);
    await conn.commit();
    return { success: true, gameRoom: { gameRoomId: room.id, name: room.name, roomCode: room.roomCode, status: 'pending_review' } };
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// Staff edit a player's application in their own room.
async function updateApplication(phone, gameRoomId, updates) {
  const normalizedPhone = normalizePhone(phone);
  const existing = await getApplication(normalizedPhone, gameRoomId);

  if (!existing) {
    return { success: false, code: 'NOT_FOUND' };
  }

  const merged = {
    name: updates.name !== undefined ? updates.name || '' : existing.name,
    email: updates.email !== undefined ? updates.email || '' : existing.email,
    playerMobileId: updates.playerMobileId !== undefined ? updates.playerMobileId || '' : existing.playerMobileId,
    playerId: updates.playerId !== undefined ? updates.playerId || null : existing.playerId ?? null,
    facebook: updates.facebook !== undefined ? updates.facebook || '' : existing.facebook,
    instagram: updates.instagram !== undefined ? updates.instagram || '' : existing.instagram,
    telegram: updates.telegram !== undefined ? updates.telegram || '' : existing.telegram,
  };

  if (merged.playerId !== null && !/^\d+$/.test(String(merged.playerId))) {
    return { success: false, code: 'INVALID_PLAYER_ID', application: existing };
  }

  const [result] = await db.query(
    `UPDATE applications
     SET name = ?, email = ?, player_mobile_id = ?, player_id = ?, facebook = ?, instagram = ?, telegram = ?
     WHERE phone = ? AND game_room_id = ? AND status IN ('pending_review', 'approved')`,
    [merged.name, merged.email, merged.playerMobileId, merged.playerId, merged.facebook, merged.instagram, merged.telegram,
      normalizedPhone, gameRoomId],
  );
  if (!result.affectedRows) {
    return { success: false, code: 'REVIEW_CLOSED', application: existing };
  }

  const application = await getApplication(normalizedPhone, gameRoomId);
  return { success: true, application };
}

async function decideApplication(phone, gameRoomId, decision, reviewer) {
  const normalizedPhone = normalizePhone(phone);
  const application = await getApplication(normalizedPhone, gameRoomId);

  if (!application) return { success: false, code: 'NOT_FOUND', application: null };
  if (!['approved', 'rejected'].includes(decision)) return { success: false, code: 'INVALID_DECISION', application };

  if (decision === 'approved') {
    const hasPlayerId = String(application.playerId ?? '').trim() !== '';
    const hasPlayerMobileId = String(application.playerMobileId ?? '').trim() !== '';

    if (!hasPlayerId || !hasPlayerMobileId) {
      return { success: false, code: 'MISSING_REQUIRED_FIELDS', application };
    }
  }

  const [result] = await db.query(
    `UPDATE applications
     SET status = ?, reviewed_at = NOW(), review_decision = ?, review_reviewer = ?
     WHERE phone = ? AND game_room_id = ? AND status = 'pending_review'`,
    [decision, decision, reviewer || 'Supervisor', normalizedPhone, gameRoomId],
  );
  if (result.affectedRows && decision === 'approved') {
    // Deposits PayFe already saved for this player now count for rewards.
    await flagPlayerForPayfeRewards(db, normalizedPhone, gameRoomId);
  }
  const updated = await getApplication(normalizedPhone, gameRoomId);
  if (!result.affectedRows) return { success: false, code: 'REVIEW_CLOSED', application: updated };
  return { success: true, application: updated };
}

async function resetSignupState() {
  // Empties player tables, so it only ever runs in test mode on a database named *_test.
  if (process.env.NODE_ENV !== 'test' || !String(process.env.DB_NAME || '').endsWith('_test')) {
    throw new Error('resetSignupState is only available for the isolated test database (DB_NAME ending in _test)');
  }

  await db.query('DELETE FROM signup_sessions');
  await db.query('DELETE FROM customer_usage');
  await db.query('DELETE FROM transactions');
  await db.query('DELETE FROM customers');
  await db.query('DELETE FROM applications');
}

module.exports = {
  normalizePhone,
  isValidUsPhone,
  createSignupSession,
  verifySignupOtp,
  getApplication,
  listApplications,
  updateApplication,
  decideApplication,
  pickLoginRoom,
  joinGameRoom,
  loginCustomer,
  createCustomerPasswordReset,
  updateCustomerPassword,
  resetSignupState,
};
