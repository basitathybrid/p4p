const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { notifySignupPending } = require('./notificationService');
const { findRoomByCode, listMemberships } = require('./gameRooms');
const { flagPlayerForPayfeRewards } = require('./payfeRewards');
const referrals = require('./referrals');
const { recentlyMoved } = require('./movedPhones');
const { keepClock } = require('./disableRule');
const { isFeatureOn } = require('./roomFeatures');
const { PROFILE_GAME, waitingFor, openRequest } = require('./accountRequests');
const { beginCalmly, tryAgain } = require('./busyDatabase');
const { lockLogin, playsElsewhere } = require('./oneRoom');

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
    // 'left': the player deleted the room from their list (roomExit.js).
    status: row.left_at ? 'left' : row.status,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : null,
    detailsSentAt: row.details_sent_at ? new Date(row.details_sent_at).getTime() : null,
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
// to it, else their first approved room, else their latest membership. needsRoomChoice
// asks them which room to open at every sign-in, unless every room turned them down.
async function pickLoginRoom(phone, conn = db) {
  const [[account]] = await conn.query(
    'SELECT last_game_room_id FROM customers WHERE phone = ?',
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
    needsRoomChoice: usable.length > 0,
  };
}

// For the message at sign-in: every room this player belongs to is frozen.
async function playsInFrozenRoom(phone, conn = db) {
  const [rows] = await conn.query(
    "SELECT 1 FROM applications a JOIN game_rooms r ON r.id = a.game_room_id AND r.is_active = 0 WHERE a.phone = ? AND a.status <> 'rejected' LIMIT 1",
    [phone],
  );
  return rows.length > 0;
}

// Proves that a code is typed on the device that filled in this very sign-up. Without it, someone
// could start a second sign-up for your number with their own password, and your code would
// open the account for them. The stored password hash has a random salt, so every sign-up has
// its own key and nothing more has to be stored.
function signupKeyFor(phone, passwordHash) {
  return crypto.createHmac('sha256', String(passwordHash)).update(`signup:${phone}`).digest('hex');
}

function isSignupKey(key, phone, passwordHash) {
  const given = Buffer.from(String(key || ''));
  const right = Buffer.from(signupKeyFor(phone, passwordHash));
  return given.length === right.length && crypto.timingSafeEqual(given, right);
}

// For the message at sign-in: they deleted every game room they had.
async function leftEveryRoom(phone, conn = db) {
  const [[row]] = await conn.query('SELECT COUNT(*) AS total, SUM(left_at IS NOT NULL) AS left_rooms FROM applications WHERE phone = ?', [phone]);
  return Number(row.left_rooms) > 0 && Number(row.left_rooms) === Number(row.total);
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
    // They never typed their sign-up code. Only said to someone who knows the password they chose.
    const [[unfinished]] = await db.query('SELECT password_hash FROM signup_sessions WHERE phone = ?', [normalizedPhone]);
    const theirs = unfinished?.password_hash && await bcrypt.compare(String(password), unfinished.password_hash);
    // Their number was changed. Also only said to someone who knows the password.
    const moved = theirs ? null : await recentlyMoved(normalizedPhone);
    if (moved && await bcrypt.compare(String(password), moved.passwordHash)) return { success: false, code: 'NUMBER_CHANGED' };
    return { success: false, code: theirs ? 'SIGNUP_UNFINISHED' : 'INVALID_CREDENTIALS' };
  }

  const passwordMatches = await bcrypt.compare(String(password), rows[0].password_hash);

  if (!passwordMatches) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  return { success: true, phone: normalizedPhone };
}

async function updateCustomerPassword(phone, password) {
  const passwordHash = await bcrypt.hash(String(password), 10);
  await db.query('UPDATE customers SET password_hash = ? WHERE phone = ?', [passwordHash, normalizePhone(phone)]);
  // Whoever knew the old password may have asked for another phone number.
  await db.query("UPDATE player_phone_changes SET status = 'cancelled', decided_at_utc = UTC_TIMESTAMP() WHERE old_phone = ? AND status = 'pending'", [normalizePhone(phone)]);
}

// takeText (optional) counts the text about to be sent: { ok, retryAfterSeconds }. It is asked last,
// so a refused sign-up neither counts nor replaces anything.
async function createSignupSession(payload, { takeText } = {}) {
  let text = null; // one text is counted, however often it is tried
  return signUpOnce(payload, { takeText: takeText && ((phone) => { text ||= takeText(phone); return text; }) });
}

// The number may not be used after all.
const dropSignup = (phone) => db.query('DELETE FROM signup_sessions WHERE phone = ?', [phone]);

const signUpOnce = tryAgain(async (payload, { takeText }) => {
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

  // "New Account? Request Account" on the form: the staff make them a Mobile ID.
  const wantsAccount = payload.requestAccount === true;

  // It may be empty: a new player gets one with their first game account. Staff cannot approve without it.
  if (!wantsAccount && String(payload.playerMobileId || '').trim().length > 64) {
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

  // Another player's number until a short time ago: deposits under it may still be theirs.
  if (await recentlyMoved(phone)) return { success: false, code: 'NUMBER_CHANGED' };

  const otpCode = generateOtpCode();
  const passwordHash = await bcrypt.hash(String(payload.password), 10);
  const conn = await db.getConnection();

  try {
    await beginCalmly(conn);
    // A finished lockout is forgotten.
    await conn.query('DELETE FROM signup_sessions WHERE phone = ? AND locked_until IS NOT NULL AND locked_until <= NOW()', [phone]);
    const [[session]] = await conn.query(
      `SELECT attempts, locked_until IS NOT NULL AS is_locked,
              GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), locked_until)) AS retry_after_seconds,
              TIMESTAMPDIFF(SECOND, otp_created_at, NOW()) AS age_seconds
       FROM signup_sessions WHERE phone = ? FOR UPDATE`,
      [phone],
    );
    const memberships = await listMemberships(phone, conn);
    const inThisRoom = memberships.find((membership) => membership.gameRoomId === room.id);
    const activeElsewhere = await playsElsewhere(conn, phone, room.id);

    let code = 'OK';
    if (inThisRoom && inThisRoom.status !== 'rejected') code = 'PHONE_EXISTS';
    else if (activeElsewhere) code = 'ACCOUNT_EXISTS';

    if (code !== 'OK') {
      await conn.rollback();
      return { success: false, code, gameRoom: { name: room.name, roomCode: room.roomCode } };
    }

    // Locked by wrong codes a moment ago, in another request.
    if (session && Number(session.is_locked)) {
      await conn.rollback();
      return { success: false, code: 'SIGNUP_LOCKED', retryAfterSeconds: Number(session.retry_after_seconds) || 0 };
    }
    const text = takeText ? takeText(phone) : { ok: true };
    if (!text.ok) {
      await conn.rollback();
      return { success: false, code: 'TOO_MANY_TRIES', retryAfterSeconds: text.retryAfterSeconds };
    }

    // An unfinished sign-up is replaced: nobody has proved that the number is theirs yet. Wrong
    // codes typed in the last half hour still count, so starting again gives no extra guesses.
    const attempts = session && Number(session.age_seconds) <= SESSION_TTL_SECONDS ? Number(session.attempts) || 0 : 0;
    if (session) await conn.query('DELETE FROM signup_sessions WHERE phone = ?', [phone]);

    await conn.query(
      `INSERT INTO signup_sessions (
         phone, profile_id, name, email, player_mobile_id, player_id,
         facebook, instagram, telegram, password_hash, otp_code, otp_created_at,
         attempts, locked_until, status, referral_code, game_room_id, wants_account
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, NULL, 'otp_pending', ?, ?, ?)`,
      [
        phone, `profile-${phone}`, payload.name || '', payload.email || '', wantsAccount ? '' : payload.playerMobileId || '', playerId || null,
        payload.facebook || '', payload.instagram || '', payload.telegram || '', passwordHash, otpCode, attempts, referralCode, room.id, wantsAccount ? 1 : 0,
      ],
    );
    await conn.commit();

    return {
      success: true,
      phone,
      otpCode,
      expiresInMinutes: 30,
      sessionId: phone,
      signupKey: signupKeyFor(phone, passwordHash),
      gameRoom: { name: room.name, roomCode: room.roomCode },
    };
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
});

// Before a code is checked or another is sent: is this the sign-up filled in on this device, and
// is it still open? Nothing is counted here, so a stranger cannot lock someone's sign-up.
async function checkSignupKey(phone, signupKey) {
  const normalizedPhone = normalizePhone(phone);
  const [[session]] = await db.query(
    `SELECT password_hash, TIMESTAMPDIFF(SECOND, otp_created_at, NOW()) AS age_seconds,
            locked_until IS NOT NULL AND NOW() < locked_until AS is_locked,
            GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), locked_until)) AS retry_after_seconds
     FROM signup_sessions WHERE phone = ?`,
    [normalizedPhone],
  );
  if (!session || !isSignupKey(signupKey, normalizedPhone, session.password_hash)) return { ok: false, code: 'SIGNUP_OVER' };
  if (Number(session.is_locked)) return { ok: false, code: 'LOCKED', locked: true, retryAfterSeconds: Number(session.retry_after_seconds) || 0 };
  if (Number(session.age_seconds) > SESSION_TTL_SECONDS) return { ok: false, code: 'SIGNUP_OVER' };
  return { ok: true, phone: normalizedPhone };
}

// A new code for the same sign-up gives it another half hour.
async function renewSignup(phone) {
  await db.query('UPDATE signup_sessions SET otp_created_at = NOW() WHERE phone = ?', [normalizePhone(phone)]);
}

const verifySignupOtp = tryAgain(async (phone, otpCode, twilioVerified = false, signupKey = undefined) => {
  const normalizedPhone = normalizePhone(phone);
  const conn = await db.getConnection();

  try {
    await beginCalmly(conn);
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
    // Replaced by another sign-up while the code was being checked.
    if (signupKey !== undefined && !isSignupKey(signupKey, normalizedPhone, session.password_hash)) return fail({ code: 'SIGNUP_OVER' });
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
    // Joined another room while the code was on its way. Nothing of this sign-up is kept.
    if (await playsElsewhere(conn, normalizedPhone, gameRoomId)) {
      await conn.rollback();
      return { success: false, code: 'ACCOUNT_EXISTS' };
    }
    await conn.query(
      `INSERT INTO applications (
         phone, game_room_id, profile_id, name, email, player_mobile_id, player_id,
         facebook, instagram, telegram, status, submitted_at, signed_up_at_utc, reviewed_at, review_decision, review_reviewer
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', NOW(), UTC_TIMESTAMP(), NULL, NULL, NULL)
       ON DUPLICATE KEY UPDATE
         profile_id = VALUES(profile_id), name = VALUES(name), email = VALUES(email),
         player_mobile_id = VALUES(player_mobile_id), player_id = VALUES(player_id), facebook = VALUES(facebook),
         instagram = VALUES(instagram), telegram = VALUES(telegram),
         status = 'pending_review', submitted_at = NOW(), signed_up_at_utc = UTC_TIMESTAMP(), id_needed = 1,
         left_at = NULL, details_sent_at = NULL, reviewed_at = NULL, review_decision = NULL, review_reviewer = NULL`,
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
    // Only now that the number is proved. It is a normal game account request from here on.
    if (Number(session.wants_account) && await isFeatureOn(gameRoomId, 'game_accounts', conn) && !await waitingFor(conn, normalizedPhone, gameRoomId, PROFILE_GAME)) {
      await openRequest(conn, {
        actor: { role: 'customer', name: 'Player (sign-up)', gameRoomId },
        phone: normalizedPhone, gameRoomId, account: application, request: { game: PROFILE_GAME, accountType: 'new' }, atSignup: true,
      });
    }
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
});

// A player already signed in, whom no game room has any more, asks to join one. The room's staff approve it
// like a sign-up. Their name, email and socials are copied from their current membership.
const joinGameRoom = tryAgain(async (phone, { roomCode, playerId, playerMobileId }, fromRoomId) => {
  const normalizedPhone = normalizePhone(phone);
  const room = await findRoomByCode(roomCode);
  if (!room) return { success: false, code: 'INVALID_GAME_ROOM' };

  const mobileId = String(playerMobileId || '').trim();
  if (mobileId.length > 64) return { success: false, code: 'INVALID_PLAYER_MOBILE_ID' };
  const numericPlayerId = playerId == null ? '' : String(playerId).trim();
  if (numericPlayerId && !/^\d{1,19}$/.test(numericPlayerId)) return { success: false, code: 'INVALID_PLAYER_ID' };

  const conn = await db.getConnection();
  try {
    await beginCalmly(conn);
    await lockLogin(conn, normalizedPhone);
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
    // They play there already, with their new number.
    if (!existing && await recentlyMoved(normalizedPhone, { conn, gameRoomId: room.id })) {
      await conn.rollback();
      return { success: false, code: 'NUMBER_CHANGED' };
    }
    if (existing && existing.status !== 'rejected') {
      await conn.rollback();
      return { success: false, code: existing.status === 'approved' ? 'ALREADY_MEMBER' : 'ALREADY_PENDING', gameRoom: room };
    }
    if (await playsElsewhere(conn, normalizedPhone, room.id)) {
      await conn.rollback();
      return { success: false, code: 'OTHER_ROOM' };
    }
    await conn.query(
      `INSERT INTO applications (
         phone, game_room_id, profile_id, name, email, player_mobile_id, player_id,
         facebook, instagram, telegram, status, submitted_at, signed_up_at_utc, reviewed_at, review_decision, review_reviewer
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', NOW(), UTC_TIMESTAMP(), NULL, NULL, NULL)
       ON DUPLICATE KEY UPDATE
         player_mobile_id = VALUES(player_mobile_id), player_id = VALUES(player_id),
         status = 'pending_review', submitted_at = NOW(), signed_up_at_utc = UTC_TIMESTAMP(), id_needed = 1,
         left_at = NULL, details_sent_at = NULL, reviewed_at = NULL, review_decision = NULL, review_reviewer = NULL`,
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
});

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

  const conn = await db.getConnection();
  let result;
  try {
    await beginCalmly(conn);
    if (decision === 'approved' && application.status === 'pending_review') {
      await lockLogin(conn, normalizedPhone);
      if (await playsElsewhere(conn, normalizedPhone, gameRoomId, ['approved'])) {
        await conn.rollback();
        return { success: false, code: 'OTHER_ROOM', application };
      }
    }
    [result] = await conn.query(
      `UPDATE applications
       SET status = ?, reviewed_at = NOW(), review_decision = ?, review_reviewer = ?
       WHERE phone = ? AND game_room_id = ? AND status = 'pending_review'`,
      [decision, decision, reviewer || 'Supervisor', normalizedPhone, gameRoomId],
    );
    await conn.commit();
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
  if (result.affectedRows && decision === 'approved') {
    await keepClock(db, normalizedPhone, gameRoomId);
    // Deposits PayFe already saved for this player now count for rewards.
    await require('./tierWelcome').giveFreeDays(db, gameRoomId, { phone: normalizedPhone }); // loaded here: it needs this file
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
  MIN_PASSWORD_LENGTH,
  normalizePhone,
  isValidUsPhone,
  createSignupSession,
  dropSignup,
  checkSignupKey,
  renewSignup,
  verifySignupOtp,
  getApplication,
  listApplications,
  updateApplication,
  decideApplication,
  pickLoginRoom,
  playsInFrozenRoom,
  leftEveryRoom,
  joinGameRoom,
  loginCustomer,
  updateCustomerPassword,
  resetSignupState,
};
