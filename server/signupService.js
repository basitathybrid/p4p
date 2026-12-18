const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./db');
const { notifySignupPending } = require('./notificationService');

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

async function getApplication(phone) {
  const normalizedPhone = normalizePhone(phone);
  const [rows] = await db.query('SELECT * FROM applications WHERE phone = ?', [normalizedPhone]);
  return mapApplicationRow(rows[0]);
}

// Only the applications of one game room: staff never see another room's players.
async function listApplications(status, gameRoomId) {
  const [rows] = status
    ? await db.query('SELECT * FROM applications WHERE game_room_id = ? AND status = ? ORDER BY submitted_at DESC', [gameRoomId, status])
    : await db.query('SELECT * FROM applications WHERE game_room_id = ? ORDER BY submitted_at DESC', [gameRoomId]);

  return rows.map(mapApplicationRow);
}

async function getRegisteredPhones() {
  const [rows] = await db.query("SELECT phone FROM applications WHERE status = 'approved'");
  return rows.map((row) => row.phone);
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

  const [rows] = await db.query(
    `SELECT customers.phone, applications.name, applications.email
     FROM customers
     INNER JOIN applications ON applications.phone = customers.phone
     WHERE LOWER(applications.email) = ?
     LIMIT 1`,
    [normalizedEmail]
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

  const otpCode = generateOtpCode();
  const passwordHash = await bcrypt.hash(String(payload.password), 10);
  const conn = await db.getConnection();

  try {
    await conn.query(
      'CALL sp_start_signup(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, @p_result_code, @p_profile_id)',
      [
        phone,
        payload.name || '',
        payload.email || '',
        payload.playerMobileId || '',
        playerId || null,
        payload.facebook || '',
        payload.instagram || '',
        payload.telegram || '',
        passwordHash,
        otpCode,
      ]
    );

    const [[outParams]] = await conn.query('SELECT @p_result_code AS result_code, @p_profile_id AS profile_id');

    if (outParams.result_code !== 'OK') {
      return { success: false, code: outParams.result_code };
    }

    return {
      success: true,
      phone,
      otpCode,
      expiresInMinutes: 30,
      sessionId: phone,
    };
  } finally {
    conn.release();
  }
}

async function verifySignupOtp(phone, otpCode, twilioVerified = false) {
  const normalizedPhone = normalizePhone(phone);
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();
    await conn.query(
      'CALL sp_verify_otp(?, ?, ?, ?, ?, @p_result_code, @p_attempts, @p_locked, @p_retry_after_seconds)',
      [normalizedPhone, twilioVerified ? TWILIO_VERIFIED_OTP : otpCode == null ? '' : String(otpCode), MAX_ATTEMPTS, SESSION_TTL_SECONDS, LOCKOUT_SECONDS]
    );

    const [[outParams]] = await conn.query(
      'SELECT @p_result_code AS result_code, @p_attempts AS attempts, @p_locked AS locked, @p_retry_after_seconds AS retry_after_seconds'
    );

    const attempts = outParams.attempts || 0;

    if (outParams.result_code !== 'OK') {
      await conn.commit();
      return {
        success: false,
        code: outParams.result_code,
        attempts,
        locked: Boolean(outParams.locked),
        retryAfterSeconds: outParams.retry_after_seconds || 0,
      };
    }

    await notifySignupPending(conn, normalizedPhone);
    const [rows] = await conn.query('SELECT * FROM applications WHERE phone = ?', [normalizedPhone]);
    const application = mapApplicationRow(rows[0]);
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

async function updateApplication(phone, updates) {
  const normalizedPhone = normalizePhone(phone);
  const existing = await getApplication(normalizedPhone);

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

  const conn = await db.getConnection();

  try {
    await conn.query(
      'CALL sp_update_application(?, ?, ?, ?, ?, ?, ?, ?, @p_result_code)',
      [normalizedPhone, merged.name, merged.email, merged.playerMobileId, merged.playerId, merged.facebook, merged.instagram, merged.telegram]
    );

    const [[outParams]] = await conn.query('SELECT @p_result_code AS result_code');

    if (outParams.result_code !== 'OK') {
      return { success: false, code: outParams.result_code, application: existing };
    }

    const application = await getApplication(normalizedPhone);
    return { success: true, application };
  } finally {
    conn.release();
  }
}

async function decideApplication(phone, decision, reviewer) {
  const normalizedPhone = normalizePhone(phone);
  const application = await getApplication(normalizedPhone);

  if (decision === 'approved') {
    const hasPlayerId = application && String(application.playerId ?? '').trim() !== '';
    const hasPlayerMobileId = application && String(application.playerMobileId ?? '').trim() !== '';

    if (!application || !hasPlayerId || !hasPlayerMobileId) {
      return { success: false, code: 'MISSING_REQUIRED_FIELDS', application };
    }
  }

  const conn = await db.getConnection();

  try {
    await conn.query(
      'CALL sp_decide_application(?, ?, ?, @p_result_code)',
      [normalizedPhone, decision, reviewer || 'Supervisor']
    );

    const [[outParams]] = await conn.query('SELECT @p_result_code AS result_code');

    if (outParams.result_code !== 'OK') {
      const application = await getApplication(normalizedPhone);
      return { success: false, code: outParams.result_code, application };
    }

    const application = await getApplication(normalizedPhone);
    return { success: true, application };
  } finally {
    conn.release();
  }
}

async function resetSignupState() {
  if (process.env.NODE_ENV !== 'test' || process.env.DB_NAME === 'p4p') {
    throw new Error('resetSignupState is only available for the isolated test database');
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
  getRegisteredPhones,
  loginCustomer,
  createCustomerPasswordReset,
  updateCustomerPassword,
  resetSignupState,
};
