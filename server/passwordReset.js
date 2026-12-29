const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const twilioService = require('./services/twilioService');
const emailService = require('./services/emailService');
const { noteResetTrouble, solved } = require('./signupProblems');
const { MIN_PASSWORD_LENGTH, isValidUsPhone, normalizePhone, updateCustomerPassword } = require('./signupService');

// Forgot password: the player enters their sign-up phone number and gets a code, by text (from
// the same Twilio service as the sign-up code) or by email. With it they choose a new password.
//
// Nothing here says whether a phone number has an account: a number without one gets the
// same answers, the same limits and no message. Both ways share the limits.

const WINDOW_MS = 30 * 60 * 1000;
const MAX_CODES = 3;
const MAX_TRIES = 5;
const EMAIL_CODE_MINUTES = 10;

// Counts per phone number, forgotten after half an hour. Twilio keeps its own limits as well,
// so a server restart does not open the door.
function createLimiter(max, now = () => Date.now()) {
  const counts = new Map();
  return {
    // Counts this try at once, so several at the same moment cannot slip through.
    take(key) {
      const time = now();
      if (counts.size > 1000) {
        for (const [phone, entry] of counts) if (entry.until <= time) counts.delete(phone);
      }
      const entry = counts.get(key);
      if (!entry || entry.until <= time) {
        counts.set(key, { used: 1, until: time + WINDOW_MS });
        return { ok: true };
      }
      if (entry.used >= max) return { ok: false, retryAfterSeconds: Math.ceil((entry.until - time) / 1000) };
      entry.used += 1;
      return { ok: true };
    },
    clear: (key) => counts.delete(key),
  };
}

const codeLimit = createLimiter(MAX_CODES);
const tryLimit = createLimiter(MAX_TRIES);

async function hasAccount(phone) {
  const [rows] = await db.query('SELECT 1 FROM customers WHERE phone = ?', [phone]);
  return rows.length > 0;
}

// The email must be the same in every game room the player belongs to: each room's staff can edit
// it on their own copy, and must not be able to take over the login the other rooms share.
async function accountEmail(phone) {
  const [rows] = await db.query(
    `SELECT DISTINCT LOWER(TRIM(COALESCE(applications.email, ''))) AS email
     FROM customers JOIN applications ON applications.phone = customers.phone
     WHERE customers.phone = ? AND applications.status <> 'rejected'`,
    [phone],
  );
  return rows.length === 1 && rows[0].email.includes('@') ? rows[0].email : null;
}

// The codes sent by email, one per phone number: a new one replaces the last. They are kept in
// memory only, so after a server restart the player asks for a new one.
const emailCodes = new Map();

function makeEmailCode(phone) {
  const time = Date.now();
  for (const [key, entry] of emailCodes) if (entry.until <= time) emailCodes.delete(key);
  const code = String(crypto.randomInt(1000000)).padStart(6, '0');
  emailCodes.set(phone, { code, until: time + EMAIL_CODE_MINUTES * 60 * 1000 });
  return code;
}

// Right only once, and gone before anything else happens.
function useEmailCode(phone, code) {
  const entry = emailCodes.get(phone);
  if (!entry || entry.until <= Date.now() || code.length !== entry.code.length
    || !crypto.timingSafeEqual(Buffer.from(code), Buffer.from(entry.code))) return false;
  emailCodes.delete(phone);
  return true;
}

const tooMany = (res, { retryAfterSeconds }) => res.status(429).json({
  success: false,
  code: 'TOO_MANY_TRIES',
  retryAfterSeconds,
  message: `Too many tries. Please try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.`,
});

const invalidPhone = (res) => res.status(400).json({ success: false, code: 'INVALID_PHONE', message: 'Enter a valid 10-digit US phone number.' });

const router = express.Router();

router.post('/code', async (req, res) => {
  if (!isValidUsPhone(req.body?.phone)) return invalidPhone(res);
  const phone = normalizePhone(req.body.phone);
  const byEmail = req.body.via === 'email';
  const allowed = codeLimit.take(phone);
  if (!allowed.ok) return tooMany(res, allowed);

  try {
    if (byEmail) {
      const email = await accountEmail(phone);
      if (email) {
        emailService.sendPasswordCodeEmail({ email, code: makeEmailCode(phone), minutes: EMAIL_CODE_MINUTES })
          .catch((error) => { console.error('password reset email failed:', error.message); noteResetTrouble(phone, 'email_failed'); });
      } else noteResetTrouble(phone, 'no_email');
      return res.json({ success: true, message: 'If this number has an account, we have sent a code to its email. Check your spam folder too.' });
    }
    if (await hasAccount(phone)) {
      // Not waited for: a slower answer would give away that the number has an account.
      twilioService.startOtpVerification(phone)
        .catch((error) => { console.error('password reset text failed:', error.code || '', error.message); noteResetTrouble(phone, 'text_failed'); });
    }
    return res.json({ success: true, message: 'If this number has an account, we have sent it a code by text message.' });
  } catch (error) {
    console.error('password reset code failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'We could not send a code right now. Please try again later or contact support.' });
  }
});

router.post('/reset', async (req, res) => {
  const { code, password } = req.body || {};
  if (!isValidUsPhone(req.body?.phone)) return invalidPhone(res);
  const byEmail = req.body.via === 'email';
  const cleanCode = String(code ?? '').trim();
  if (!/^\d{4,10}$/.test(cleanCode)) {
    return res.status(400).json({ success: false, code: 'CODE_INVALID', message: `Enter the code from the ${byEmail ? 'email' : 'text message'}.` });
  }
  // Before the code is checked: a code works only once.
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || !password.trim()) {
    return res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
  }

  const phone = normalizePhone(req.body.phone);
  const allowed = tryLimit.take(phone);
  if (!allowed.ok) {
    noteResetTrouble(phone, 'too_many_tries');
    return tooMany(res, allowed);
  }

  try {
    const check = byEmail ? { ok: useEmailCode(phone, cleanCode) } : await twilioService.checkOtpVerification(phone, cleanCode).catch((error) => {
      // Twilio has no code waiting for this number: never sent, too old, or already used.
      if (Number(error.status) === 404) return { ok: false };
      throw error;
    });
    if (!check.ok || !(await hasAccount(phone))) {
      noteResetTrouble(phone, 'wrong_code');
      return res.status(400).json({ success: false, code: 'CODE_INVALID', message: 'This code is wrong or has expired. Check it, or ask for a new one.' });
    }
    await updateCustomerPassword(phone, password);
    // Whoever knew the old password may have added their own face or finger. The owner turns it on again.
    await db.query('DELETE FROM player_passkeys WHERE phone = ?', [phone]);
    emailCodes.delete(phone);
    tryLimit.clear(phone);
    codeLimit.clear(phone);
    solved(phone);
    return res.json({ success: true, message: 'Your password has been changed. Log in with your new password.' });
  } catch (error) {
    console.error('password reset failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'We could not change your password. Ask for a new code and try again, or contact support.' });
  }
});

module.exports = { router, createLimiter, MAX_CODES, MAX_TRIES, WINDOW_MS, EMAIL_CODE_MINUTES };
