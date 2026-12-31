// Birthday Freeplay's ID check with Didit. The player taps one button, does the check on Didit's
// page and comes back. We then read the result from Didit ourselves (its message, the player
// coming back, or the timed job only say "look now"), and:
//   - everything matches: the birthday is verified by itself, also when Didit's only doubt is a
//     location that was not shared or not exact;
//   - Didit declined it, or the player is under 18: rejected, and they can try again;
//   - the same person is verified or waiting on another account of the room, or anything else: a supervisor decides, on the same page as uploaded photos.
// Didit's copy is deleted as soon as we have what we need. The ID photo is kept here only while a
// supervisor has to look at it.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const didit = require('./didit');
const { codesOf, explain, onlyLocationMissing } = require('./diditReasons');
const { requireCustomerAuth } = require('./auth');
const { notifySupervisors } = require('./notificationService');
const { validateFile } = require('./supportChat');
const { requestRoomId } = require('./gameRooms');
const { bonusStatus, loadRefusal } = require('./bonusRules');

// Each finished check costs money, so a player gets a few a day.
const CHECKS_A_DAY = 3;
const FORGET_AFTER_DAYS = 7;
const DONE = new Set(['Approved', 'Declined', 'In Review']);
const ENDED = new Set(['Expired', 'Kyc Expired']);
const US_PLACES = new Set(['USA', 'PRI', 'GUM', 'VIR', 'ASM', 'MNP']);
const REVIEWER = 'Didit';

// ---------- Pure: what a result means ----------

const words = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'.]/g, '').split(/[^a-z0-9]+/).filter(Boolean);

// The account's first and last name must both be on the ID; middle names may be missing.
function namesMatch(accountName, idName) {
  const account = words(accountName);
  const onId = new Set(words(idName));
  return account.length > 1 && onId.has(account[0]) && onId.has(account.at(-1));
}

function idTypeOf(document) {
  const type = `${document.document_type || ''} ${document.document_subtype || ''}`.toLowerCase();
  if (/driv/.test(type)) return 'drivers_license';
  if (/passport/.test(type)) return /card/.test(type) ? 'passport_card' : 'passport';
  if (/resident|residence/.test(type)) return 'permanent_resident_card';
  if (/military/.test(type)) return 'military_id';
  return 'state_id';
}

const DECLINED = [
  [/EXPIRED/, 'expired'],
  [/BLURRY|RECOGNIZE|UNREADABLE|QUALITY|NOT_DETECTED/, 'unreadable'],
];

// result: Didit's answer. Returns { action: 'wait' | 'ended' | 'approve' | 'review' | 'reject',
// dob, idName, idType, note, reason, photoUrl }.
function judge(result, accountName, { validateDob, rejectReasons, today }) {
  if (ENDED.has(result?.status)) return { action: 'ended' };
  if (!DONE.has(result?.status)) return { action: 'wait' };
  const document = (Array.isArray(result.id_verifications) && result.id_verifications[0]) || {};
  const { dob, error: dobError } = validateDob(document.date_of_birth);
  const idName = String(document.full_name || [document.first_name, document.last_name].filter(Boolean).join(' ')).trim().slice(0, 255);
  const found = { dob: dob || null, idName, idType: idTypeOf(document), photoUrl: document.front_image || null };
  if (result.status === 'Declined') {
    const risks = [result.id_verifications, result.liveness_checks, result.face_matches].flat()
      .flatMap((item) => item?.warnings || []).map((warning) => String(warning?.risk || '')).join(' ');
    const key = DECLINED.find(([pattern]) => pattern.test(risks))?.[1];
    return { ...found, action: 'reject', reason: (dobError && document.date_of_birth && dobError) || rejectReasons[key] || "The ID check couldn't confirm your ID. Please try again with your own ID, in good light." };
  }
  if (!dob) {
    return { ...found, action: 'reject', reason: document.date_of_birth ? dobError : rejectReasons.unreadable };
  }
  const expires = String(document.expiration_date || '').slice(0, 10);
  const notes = [
    ...(result.status === 'In Review' && !onlyLocationMissing(result) ? explain(result) : []),
    !idName && 'The name could not be read.',
    idName && !namesMatch(accountName, idName) && 'The name on the ID is different.',
    !US_PLACES.has(String(document.issuing_state || '').toUpperCase()) && 'The ID may not be from the United States.',
    expires && expires < today && 'The ID has expired.',
  ].filter(Boolean);
  return notes.length ? { ...found, action: 'review', note: [...new Set(notes)].join(' ').slice(0, 1000) } : { ...found, action: 'approve' };
}

// ---------- The flow ----------

// `rules` come from birthdayFreeplay.js: validateDob, rejectReasons, toIsoDate, today(),
// saveVerified(conn, row, name), tellRejected(conn, row, reason), afterVerified(), playerStatus().
function createIdChecks(rules) {
  const describe = async (phone, gameRoomId) => {
    if (!didit.isReady()) return null;
    const [[open]] = await db.query(
      `SELECT returned_at_utc IS NOT NULL AS came_back FROM birthday_id_checks
       WHERE customer_phone = ? AND game_room_id = ? AND finished_at_utc IS NULL ORDER BY id DESC LIMIT 1`,
      [phone, gameRoomId],
    );
    return { test: didit.isTestMode(), checking: Boolean(Number(open?.came_back)) };
  };

  // Didit's copy goes once it is not needed; if that fails, the timed job tries again.
  async function deleteAtDidit(sessionId) {
    try {
      await didit.deleteCheck(sessionId);
      await db.query('UPDATE birthday_id_checks SET deleted_at_utc = UTC_TIMESTAMP() WHERE session_id = ?', [sessionId]);
    } catch (error) {
      console.error('delete ID check at Didit failed:', error.message);
    }
  }

  // One ID must not open the free rewards of several accounts: another player of the room who is
  // verified, or waits for it, with the same birthday and the same name on the ID or the account.
  async function sameIdElsewhere(check, { dob, idName }) {
    if (!dob || !idName) return null;
    const day = rules.toIsoDate(dob);
    const [others] = await db.query(
      `SELECT a.name, a.player_id, v.id_name FROM applications a
       LEFT JOIN customer_birthdays b ON b.customer_phone = a.phone AND b.game_room_id = a.game_room_id
       LEFT JOIN birthday_verifications v ON v.customer_phone = a.phone AND v.game_room_id = a.game_room_id AND v.status IN ('pending', 'approved')
       WHERE a.game_room_id = ? AND a.phone <> ? AND (b.date_of_birth = ? OR (v.status = 'pending' AND v.date_of_birth = ?))`,
      [check.game_room_id, check.customer_phone, day, day],
    );
    const other = others.find((row) => namesMatch(row.name, idName) || (row.id_name && namesMatch(row.id_name, idName)));
    return other ? `${other.name}${other.player_id ? ` (Player ID ${other.player_id})` : ''}` : null;
  }

  // Reads one check's result and acts on it, once, whoever asks first.
  async function settle(sessionId) {
    const [[check]] = await db.query(
      `SELECT c.id, c.customer_phone, c.game_room_id, a.name FROM birthday_id_checks c
       JOIN applications a ON a.phone = c.customer_phone AND a.game_room_id = c.game_room_id
       WHERE c.session_id = ? AND c.finished_at_utc IS NULL`,
      [sessionId],
    );
    if (!check) return 'unknown';
    const result = await didit.readResult(sessionId);
    const verdict = judge(result, check.name, rules.judging());
    if (verdict.action === 'wait') return 'wait';
    if (['approve', 'review'].includes(verdict.action)) {
      const twin = await sameIdElsewhere(check, verdict);
      if (twin) Object.assign(verdict, { action: 'review', note: [`${twin} has the same name and birthday, so this may be a second account.`, verdict.note].filter(Boolean).join(' ').slice(0, 1000) });
    }

    let photo = null;
    if (verdict.action === 'review') {
      photo = await didit.fetchPhoto(verdict.photoUrl).catch(() => null);
    }
    const photoType = photo && ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].find((type) => !validateFile(type, photo));

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[row]] = await conn.query('SELECT * FROM birthday_id_checks WHERE id = ? FOR UPDATE', [check.id]);
      if (!row || row.finished_at_utc) {
        await conn.rollback();
        return 'done';
      }
      let action = verdict.action;
      // Verified or uploaded another way in the meantime: this result is not needed.
      const [[other]] = await conn.query(
        `SELECT 1 AS yes FROM customer_birthdays WHERE customer_phone = ? AND game_room_id = ?
         UNION SELECT 1 FROM birthday_verifications WHERE customer_phone = ? AND game_room_id = ? AND status = 'pending'`,
        [row.customer_phone, row.game_room_id, row.customer_phone, row.game_room_id],
      );
      if (other) action = 'ended';
      if (action !== 'ended') {
        const status = { approve: 'approved', review: 'pending', reject: 'rejected' }[action];
        const [saved] = await conn.query(
          `INSERT INTO birthday_verifications (customer_phone, game_room_id, date_of_birth, id_type, image_type, image_data, status,
             reject_reason, reviewed_at, reviewed_by, checked_with, id_name, check_note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${action === 'review' ? 'NULL' : 'NOW()'}, ?, 'didit', ?, ?)`,
          [row.customer_phone, row.game_room_id, verdict.dob ? rules.toIsoDate(verdict.dob) : null, verdict.idType, photoType || 'image/jpeg',
            photoType ? photo : null, status, action === 'reject' ? verdict.reason : null, action === 'review' ? null : REVIEWER,
            verdict.idName || null, verdict.note || null],
        );
        const verification = { id: saved.insertId, customer_phone: row.customer_phone, game_room_id: row.game_room_id, date_of_birth: verdict.dob && rules.toIsoDate(verdict.dob) };
        const actor = { name: REVIEWER, role: 'system', gameRoomId: row.game_room_id };
        if (action === 'approve') await rules.saveVerified(conn, verification, actor);
        if (action === 'reject') await rules.tellRejected(conn, verification, actor, verdict.reason);
        if (action === 'review') {
          await notifySupervisors({
            connection: conn, gameRoomId: row.game_room_id, title: 'New ID to verify',
            message: `${check.name}'s ID check needs your decision. ${verdict.note}`,
            eventKey: `birthday-id-check:${row.id}`, actionUrl: '/supervisor/id-verifications',
            metadata: { kind: 'birthday_id', phone: row.customer_phone, actionLabel: 'Open ID Verifications' },
          });
        }
      }
      await conn.query('UPDATE birthday_id_checks SET finished_at_utc = UTC_TIMESTAMP(), outcome = ?, reasons = ? WHERE id = ?', [action, codesOf(result) || null, row.id]);
      await conn.commit();
      if (action === 'approve') rules.afterVerified();
      await deleteAtDidit(sessionId);
      return action;
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    } finally {
      conn.release();
    }
  }

  // Every 10 minutes: results we were not told about, checks nobody finished, and copies at
  // Didit that could not be deleted before.
  async function runJobs() {
    if (!didit.isReady()) return;
    await db.query(
      `UPDATE birthday_id_checks SET finished_at_utc = UTC_TIMESTAMP(), outcome = 'ended'
       WHERE finished_at_utc IS NULL AND started_at_utc < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)`,
      [FORGET_AFTER_DAYS],
    );
    const [open] = await db.query(
      `SELECT session_id FROM birthday_id_checks WHERE finished_at_utc IS NULL AND started_at_utc < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE)
       ORDER BY returned_at_utc IS NULL, id DESC LIMIT 20`,
    );
    for (const { session_id: id } of open) {
      try { await settle(id); } catch (error) { console.error('ID check failed:', error.message); }
    }
    const [left] = await db.query('SELECT session_id FROM birthday_id_checks WHERE finished_at_utc IS NOT NULL AND deleted_at_utc IS NULL ORDER BY id LIMIT 20');
    for (const { session_id: id } of left) await deleteAtDidit(id);
  }

  const router = express.Router();

  router.post('/start', requireCustomerAuth, express.json({ limit: '1kb' }), async (req, res) => {
    const refuse = (status, code, message) => res.status(status).json({ success: false, code, message });
    try {
      if (!didit.isReady()) return refuse(503, 'NOT_AVAILABLE', 'The ID check is not available right now. Upload a photo of your ID instead.');
      const phone = req.customerPhone;
      const gameRoomId = requestRoomId(req);
      const [[account]] = await db.query('SELECT status FROM applications WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
      if (account?.status !== 'approved') return refuse(403, 'FORBIDDEN', 'Your account must be approved first.');
      // A check costs money, and there is no birthday freeplay before the player has loaded enough.
      const locked = loadRefusal(await bonusStatus(db, phone, gameRoomId));
      if (locked) return refuse(403, locked.code, locked.message);
      const current = await rules.playerStatus(phone, gameRoomId);
      if (current.status === 'verified') return refuse(409, 'ALREADY_VERIFIED', 'Your birthday is already verified.');
      if (current.status === 'pending') return refuse(409, 'ALREADY_PENDING', 'Your ID is already being checked.');
      const [[used]] = await db.query(
        `SELECT COUNT(*) AS checks FROM birthday_id_checks
         WHERE customer_phone = ? AND game_room_id = ? AND outcome IN ('approve', 'review', 'reject') AND started_at_utc > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY)`,
        [phone, gameRoomId],
      );
      if (Number(used.checks) >= CHECKS_A_DAY) return refuse(429, 'TOO_MANY', 'You have tried a few times today. Try again tomorrow.');

      // Back to the page they came from; only our own sites' address is used.
      const origin = String(req.header('origin') || '');
      if (!/^https:\/\/[a-z0-9.-]+$/i.test(origin) && !/^http:\/\/localhost(:\d+)?$/.test(origin)) return refuse(400, 'VALIDATION_ERROR', 'Open this page in your browser and try again.');
      const person = crypto.createHmac('sha256', process.env.JWT_SECRET).update(`didit:${gameRoomId}:${phone}`).digest('hex').slice(0, 32);
      const { sessionId, url } = await didit.startCheck({ person, returnUrl: `${origin}/customer/birthday` });
      // Didit gives an unfinished check back, so the same one can come twice.
      await db.query(
        `INSERT INTO birthday_id_checks (session_id, customer_phone, game_room_id, started_at_utc) VALUES (?, ?, ?, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE returned_at_utc = NULL`,
        [sessionId, phone, gameRoomId],
      );
      return res.status(201).json({ success: true, url });
    } catch (error) {
      console.error('start ID check failed:', error.message);
      return refuse(502, 'NOT_AVAILABLE', 'The ID check is not available right now. Try again later.');
    }
  });

  // The player is back from Didit's page: look at their own check now.
  router.post('/refresh', requireCustomerAuth, async (req, res) => {
    const gameRoomId = requestRoomId(req);
    try {
      const [[open]] = await db.query(
        'SELECT id, session_id FROM birthday_id_checks WHERE customer_phone = ? AND game_room_id = ? AND finished_at_utc IS NULL ORDER BY id DESC LIMIT 1',
        [req.customerPhone, gameRoomId],
      );
      if (open) {
        await db.query('UPDATE birthday_id_checks SET returned_at_utc = COALESCE(returned_at_utc, UTC_TIMESTAMP()) WHERE id = ?', [open.id]);
        const outcome = await settle(open.session_id).catch((error) => { console.error('ID check failed:', error.message); return 'wait'; });
        // They came back without finishing: the button is shown again.
        if (outcome === 'wait' && req.query.status && !DONE.has(String(req.query.status))) {
          await db.query('UPDATE birthday_id_checks SET returned_at_utc = NULL WHERE id = ?', [open.id]);
        }
      }
      const [[account]] = await db.query('SELECT name FROM applications WHERE phone = ? AND game_room_id = ?', [req.customerPhone, gameRoomId]);
      return res.json({ success: true, name: account?.name || '', ...(await rules.playerStatus(req.customerPhone, gameRoomId)), idCheck: await describe(req.customerPhone, gameRoomId) });
    } catch (error) {
      console.error('refresh ID check failed:', error.message);
      return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load your ID check.' });
    }
  });

  return { router, describe, settle, runJobs, isOn: didit.isReady };
}

// Didit's messages, at /api/didit/webhook. Answered at once; the result is read afterwards.
function webhook(settle) {
  return [express.raw({ type: () => true, limit: '2mb' }), (req, res) => {
    const message = didit.readMessage(req.body, (name) => req.get(name));
    if (!message) return res.status(401).json({ success: false });
    res.json({ success: true });
    if (message.webhook_type === 'status.updated' && didit.isSessionId(message.session_id)) {
      settle(message.session_id).catch((error) => console.error('ID check failed:', error.message));
    }
    return undefined;
  }];
}

module.exports = { createIdChecks, webhook, judge, namesMatch };
