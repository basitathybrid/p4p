// PayFe sync, check-only. Every 5 minutes the server asks PayFe's Transaction Report API for
// new transactions, keeps each active game room's in payfe_transactions, and once an hour asks
// again for the last 25 hours so Pending payments that became Completed or Failed (PayFe says
// within 24 hours) and fees that arrived late are caught. Nothing here changes tiers, points or
// missions: rewards still come from the CSV upload until the platform owner switches over.
//
// The job only starts when PayFe's API key and signing secret are in the server's .env
// (PAYFE_API_KEY, PAYFE_REPORT_SIGNING_SECRET). PAYFE_SYNC=off stops it without removing them.

const express = require('express');
const db = require('./db');
const { fetchReport, formatPayfeUtc, readConfig } = require('./payfeClient');
const { processReport, planChanges } = require('./payfeReport');
const { requireSupervisorAuth } = require('./auth');
const { isOwnerRequest } = require('./roomFeatures');
const { loadMovedPhones } = require('./movedPhones');
const { writeAuditLog } = require('./auditLog');
const { applyPayfeRewards, firstFullDay, getRewardsSetting } = require('./payfeRewards');
const { toEasternWallTime } = require('./easternTime');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const TICK_MS = 5 * MINUTE;
const RECHECK_EVERY_MS = HOUR;
const RECHECK_WINDOW_MS = 25 * HOUR;
// Each regular check starts a little before the last one ended, so a transaction PayFe writes
// a moment late is not missed between two checks.
const OVERLAP_MS = 10 * MINUTE;
const LOCK_NAME = 'p4p:payfe-sync';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// What each failure means, in words the page can show as they are.
const PLAIN_ERRORS = {
  NOT_CONFIGURED: 'The PayFe keys are not on this server yet.',
  IP_NOT_ALLOWED: "PayFe refused this server's IP address. Ask PayFe to add it to the allow-list.",
  CLOCK_OFF: "PayFe says this server's clock is off. It will try again on the next check.",
  AUTH_FAILED: 'PayFe did not accept the API key or signing secret. Check them in the server settings.',
  BAD_REQUEST: 'PayFe did not accept the request. Tell the developer.',
  PAYFE_UNAVAILABLE: 'PayFe was not available. It will try again on the next check.',
  NETWORK: 'Could not reach PayFe. It will try again on the next check.',
  BAD_RESPONSE: 'PayFe sent back something unexpected. It will try again on the next check.',
  SERVER_ERROR: 'Saving the transactions failed. It will try again on the next check.',
  RATE_LIMITED: 'PayFe asked us to slow down. It will try again on the next check.',
  INCOMPLETE: 'PayFe sent fewer transactions than it said it had. Nothing was kept from this check; it will try again.',
};

// What goes in the server log for an error: its code and a message with long numbers (phone
// numbers, transaction IDs) and quoted values hidden. Database errors carry the full query and
// its values, so the error object itself is never logged.
function safeError(error) {
  const code = error?.code || error?.name || 'Error';
  const message = String(error?.sqlMessage || error?.message || '')
    .replace(/'[^']*'/g, "'…'")
    .replace(/\+?\d[\d\s-]{6,}\d/g, '[number]')
    .slice(0, 200);
  return `${code}${message ? `: ${message}` : ''}`;
}

const toNumber = (value) => (value === null || value === undefined ? null : Number(value));
const sqlUtc = (instant) => formatPayfeUtc(instant);

function isSyncConfigured(env = process.env) {
  const { apiKey, signingSecret } = readConfig(env);
  return Boolean(apiKey && signingSecret);
}

function isSyncSwitchedOff(env = process.env) {
  return String(env.PAYFE_SYNC || '').trim().toLowerCase() === 'off';
}

// A UTC DATETIME read back as a Date: mysql2 builds it from the stored fields in the server's
// own time zone, so the local getters give those fields back.
function utcFromDb(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate(), value.getHours(), value.getMinutes(), value.getSeconds()));
  }
  const parsed = new Date(`${String(value).replace(' ', 'T')}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// Which window to ask PayFe for. The hourly recheck (and the very first check) covers the
// last 25 hours; a regular check starts where the last good one ended, less the overlap.
// After an outage longer than the recheck window, checks catch up from where the last good one
// ended, at most 25 hours at a time, before rechecks start again, so no stretch is skipped.
async function chooseWindow(conn, now) {
  const [[lastRecheck]] = await conn.query(
    "SELECT MAX(window_end_utc) AS endedAt FROM payfe_sync_runs WHERE run_kind = 'recheck' AND ok = 1",
  );
  const [[lastAny]] = await conn.query('SELECT MAX(window_end_utc) AS endedAt FROM payfe_sync_runs WHERE ok = 1');
  const recheckEnded = utcFromDb(lastRecheck?.endedAt);
  const anyEnded = utcFromDb(lastAny?.endedAt);
  const earliest = new Date(now.getTime() - RECHECK_WINDOW_MS);
  if (anyEnded && anyEnded.getTime() - OVERLAP_MS < earliest.getTime()) {
    const start = new Date(anyEnded.getTime() - OVERLAP_MS);
    return { kind: 'regular', catchUp: true, start, end: new Date(start.getTime() + RECHECK_WINDOW_MS) };
  }
  if (!recheckEnded || now.getTime() - recheckEnded.getTime() >= RECHECK_EVERY_MS || !anyEnded) {
    return { kind: 'recheck', start: earliest, end: now };
  }
  const start = new Date(Math.max(anyEnded.getTime() - OVERLAP_MS, earliest.getTime()));
  return { kind: 'regular', start, end: now };
}

function storedShape(row) {
  return {
    referenceId: row.reference_id,
    transactionId: row.transaction_id,
    status: row.transaction_status,
    amountUsd: toNumber(row.amount_usd),
    feeUsd: toNumber(row.fee_usd),
    netAmountUsd: toNumber(row.net_amount_usd),
    kind: row.kind,
    refundOfReferenceId: row.refund_of_reference_id || null,
    phone: row.phone,
  };
}

// A refund is a new row on the original payment's transactionId. When the payment came in an
// earlier check, it is not in this report, so look it up in what is already stored.
// A later "Send" on the ID is linked as before; any other type only when it is on the same
// phone as the payment, so another party's row on a shared ID is never taken for a refund.
function linkStoredRefunds(transactions, storedPaymentsByTransaction) {
  for (const transaction of transactions) {
    if (transaction.kind !== 'payment') continue;
    const original = storedPaymentsByTransaction.get(transaction.transactionId);
    if (!original || original.referenceId === transaction.referenceId) continue;
    if (transaction.type === 'send' || original.phone === transaction.phone) {
      transaction.kind = 'refund';
      transaction.refundOfReferenceId = original.referenceId;
      transaction.feeUsd = null;
      transaction.netAmountUsd = null;
      transaction.fees = [];
    }
  }
  return transactions;
}

// The room's payments kept from earlier checks whose IDs appear in this report.
async function loadStoredSends(conn, gameRoomId, transactionIds) {
  if (!transactionIds.length) return new Map();
  const [rows] = await conn.query(
    `SELECT transaction_id, reference_id, phone FROM payfe_transactions
     WHERE game_room_id = ? AND kind = 'payment' AND transaction_type = 'send' AND transaction_id IN (?)`,
    [gameRoomId, transactionIds],
  );
  return new Map(rows.map((row) => [row.transaction_id, { referenceId: row.reference_id, phone: row.phone }]));
}

// Payments kept under an account that is gone since, while PayFe's number belongs to a player of the
// room: they go to that player, and count at the next step (payfeRewards.js) like new ones. The hourly
// recheck covers 25 hours, so this also puts right what an earlier check gave to nobody.
async function bringBack(conn, gameRoomId, transactions, storedByReference) {
  const other = transactions.filter(({ referenceId, phone }) => storedByReference.has(referenceId) && storedByReference.get(referenceId).phone !== phone);
  if (!other.length) return 0;
  const phones = [...new Set(other.flatMap(({ referenceId, phone }) => [phone, storedByReference.get(referenceId).phone]))];
  const [rows] = await conn.query('SELECT phone FROM applications WHERE game_room_id = ? AND phone IN (?)', [gameRoomId, phones]);
  const members = new Set(rows.map((row) => String(row.phone)));
  let moved = 0;
  for (const { referenceId, phone } of other) {
    const stored = storedByReference.get(referenceId);
    if (members.has(stored.phone) || !members.has(phone)) continue;
    await conn.query('UPDATE payfe_transactions SET phone = ?, rewards_pending = 1, last_changed_at = UTC_TIMESTAMP() WHERE reference_id = ? AND game_room_id = ? AND phone = ?', [phone, referenceId, gameRoomId, stored.phone]);
    stored.phone = phone;
    moved += 1;
  }
  return moved;
}

async function saveRoom(conn, gameRoomId, transactions) {
  if (!transactions.length) return { inserted: 0, updated: 0, unchanged: 0, statusChanges: 0 };
  // A deposit under a number the player has just changed is still theirs.
  const phoneNow = await loadMovedPhones(conn, gameRoomId);
  for (const transaction of transactions) transaction.phone = phoneNow(transaction.phone, transaction.occurredAtUtc);
  const references = transactions.map((transaction) => transaction.referenceId);
  const transactionIds = [...new Set(transactions.map((transaction) => transaction.transactionId))];
  const [storedRows] = await conn.query(
    `SELECT reference_id, transaction_id, transaction_status, amount_usd, fee_usd, net_amount_usd, kind,
            refund_of_reference_id, transaction_type, phone
     FROM payfe_transactions WHERE reference_id IN (?) OR transaction_id IN (?)`,
    [references, transactionIds],
  );
  const storedByReference = new Map(storedRows.map((row) => [row.reference_id, storedShape(row)]));
  const storedPayments = new Map();
  for (const row of storedRows) {
    if (row.kind === 'payment' && String(row.transaction_type).toLowerCase() === 'send') {
      storedPayments.set(row.transaction_id, storedShape(row));
    }
  }
  linkStoredRefunds(transactions, storedPayments);
  const rehomed = await bringBack(conn, gameRoomId, transactions, storedByReference);

  const plan = planChanges(transactions, storedByReference);
  for (const transaction of plan.inserts) {
    await conn.query(
      `INSERT INTO payfe_transactions
        (reference_id, transaction_id, game_room_id, phone, transaction_type, kind, refund_of_reference_id,
         transaction_status, transaction_system, gr_name, occurred_at_utc, occurred_at_eastern,
         amount_usd, amount_sats, fee_usd, net_amount_usd, fees_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        transaction.referenceId, transaction.transactionId, gameRoomId, transaction.phone, transaction.type,
        transaction.kind, transaction.refundOfReferenceId, transaction.status, transaction.transactionSystem,
        transaction.grName, transaction.occurredAtUtc, transaction.occurredAtEastern, transaction.amountUsd,
        transaction.amountSats, transaction.feeUsd, transaction.netAmountUsd,
        transaction.fees.length ? JSON.stringify(transaction.fees) : null,
      ],
    );
  }
  for (const { transaction, statusChange } of plan.updates) {
    await conn.query(
      `UPDATE payfe_transactions SET
         transaction_status = ?, kind = ?, refund_of_reference_id = ?, amount_usd = ?, amount_sats = ?,
         fee_usd = ?, net_amount_usd = ?, fees_json = ?, last_changed_at = UTC_TIMESTAMP(), rewards_pending = 1,
         status_changed_at = IF(?, UTC_TIMESTAMP(), status_changed_at),
         previous_status = IF(?, ?, previous_status)
       WHERE reference_id = ?`,
      [
        transaction.status, transaction.kind, transaction.refundOfReferenceId, transaction.amountUsd,
        transaction.amountSats, transaction.feeUsd, transaction.netAmountUsd,
        transaction.fees.length ? JSON.stringify(transaction.fees) : null,
        statusChange ? 1 : 0, statusChange ? 1 : 0, statusChange ? statusChange.from : null,
        transaction.referenceId,
      ],
    );
  }
  return {
    inserted: plan.inserts.length,
    updated: plan.updates.length,
    unchanged: plan.unchanged,
    ...(rehomed ? { rehomed } : {}),
    statusChanges: plan.updates.filter((update) => update.statusChange).length,
  };
}

// Applies PayFe rewards for one room in its own database transaction. A failure is logged and
// reported, and does not undo the check: the next check tries again.
async function applyRewardsSafely(conn, gameRoomId) {
  try {
    await conn.beginTransaction();
    const result = await applyPayfeRewards(conn, gameRoomId);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error(`PayFe rewards failed for game room ${gameRoomId}:`, safeError(error));
    return { enabled: true, error: 'Updating rewards from PayFe failed. The next check will try again.' };
  }
}

// One check: ask PayFe, keep each active room's transactions, record how it went.
// Never throws; returns { ok, skipped?, runId, ... }.
async function runPayfeSync({ manual = false, startedBy = null, now = new Date(), env = process.env, fetch } = {}) {
  if (!isSyncConfigured(env)) return { ok: false, code: 'NOT_CONFIGURED', message: PLAIN_ERRORS.NOT_CONFIGURED };

  const conn = await db.getConnection();
  let runId = null;
  try {
    // One check at a time, even with more than one server process.
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 0) AS acquired', [LOCK_NAME]);
    if (!Number(lock?.acquired)) return { ok: false, skipped: true, code: 'BUSY', message: 'A check is already running.' };
    try {
      const window = await chooseWindow(conn, now);
      const kind = manual ? 'manual' : window.kind;
      const [inserted] = await conn.query(
        `INSERT INTO payfe_sync_runs (run_kind, window_start_utc, window_end_utc, started_at, started_by)
         VALUES (?, ?, ?, UTC_TIMESTAMP(), ?)`,
        [kind, sqlUtc(window.start), sqlUtc(window.end), startedBy],
      );
      runId = inserted.insertId;

      const report = await fetchReport(
        { startDateTime: sqlUtc(window.start), endDateTime: sqlUtc(window.end) },
        { env, ...(fetch ? { fetch } : {}) },
      );
      if (!report.ok) {
        const message = PLAIN_ERRORS[report.code] || report.message;
        await conn.query(
          `UPDATE payfe_sync_runs SET finished_at = UTC_TIMESTAMP(), ok = 0, error_code = ?, error_message = ?,
             details_json = ? WHERE id = ?`,
          [report.code, String(message).slice(0, 500),
            JSON.stringify({ httpStatus: report.httpStatus || null, payfeMessage: report.payfeMessage || null }), runId],
        );
        return { ok: false, runId, code: report.code, message };
      }

      // A frozen room's transactions are kept too, but earn nothing (payfeRewards leaves them out).
      const [rooms] = await conn.query('SELECT id, room_code, name, is_active FROM game_rooms WHERE is_active = 1 OR delete_after IS NULL ORDER BY id');
      const totals = { roomTransactions: 0, inserted: 0, updated: 0, unchanged: 0, statusChanges: 0 };
      const perRoom = [];
      await conn.beginTransaction();
      try {
        const reportIds = [...new Set(report.rows.filter((row) => row && row.isFee !== true && row.transactionId)
          .map((row) => String(row.transactionId).trim()))];
        for (const room of rooms) {
          const storedSends = await loadStoredSends(conn, room.id, reportIds);
          const processed = processReport(report.rows, { roomCode: String(room.room_code), storedSends });
          const saved = await saveRoom(conn, room.id, processed.transactions);
          perRoom.push({ gameRoomId: room.id, name: room.name, transactions: processed.transactions.length, ...saved, counts: processed.counts });
          totals.roomTransactions += processed.transactions.length;
          for (const key of ['inserted', 'updated', 'unchanged', 'statusChanges']) totals[key] += saved[key];
        }
        await conn.commit();
      } catch (error) {
        await conn.rollback();
        throw error;
      }

      // Rooms that use PayFe for rewards: bring their transactions, tiers and missions up to date.
      totals.rewards = [];
      for (const room of rooms) {
        if (room.is_active === 0) continue;
        const rewards = await applyRewardsSafely(conn, room.id);
        if (rewards.enabled) totals.rewards.push({ gameRoomId: room.id, ...rewards });
      }

      await conn.query(
        `UPDATE payfe_sync_runs SET finished_at = UTC_TIMESTAMP(), ok = 1, rows_received = ?, room_transactions = ?,
           inserted = ?, updated = ?, unchanged = ?, details_json = ? WHERE id = ?`,
        [report.count, totals.roomTransactions, totals.inserted, totals.updated, totals.unchanged,
          JSON.stringify({ rooms: perRoom, statusChanges: totals.statusChanges, rewards: totals.rewards }), runId],
      );
      return { ok: true, runId, kind, rowsReceived: report.count, ...totals };
    } finally {
      await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]).catch(() => {});
    }
  } catch (error) {
    console.error('PayFe sync failed:', safeError(error));
    if (runId) {
      await db.query(
        "UPDATE payfe_sync_runs SET finished_at = UTC_TIMESTAMP(), ok = 0, error_code = 'SERVER_ERROR', error_message = ? WHERE id = ?",
        [PLAIN_ERRORS.SERVER_ERROR, runId],
      ).catch(() => {});
    }
    return { ok: false, runId, code: 'SERVER_ERROR', message: PLAIN_ERRORS.SERVER_ERROR };
  } finally {
    conn.release();
  }
}

let timer = null;

function startPayfeSync({ env = process.env } = {}) {
  if (timer) return { started: true };
  if (isSyncSwitchedOff(env)) {
    console.log('PayFe sync is switched off (PAYFE_SYNC=off).');
    return { started: false, reason: 'switched_off' };
  }
  if (!isSyncConfigured(env)) {
    console.log('PayFe sync is not started: the PayFe keys are not in .env.');
    return { started: false, reason: 'not_configured' };
  }
  // Then the deposits from before the sync began, until all are in (only for the $25 rule).
  const { fillPastDeposits } = require('./payfePastDeposits');
  const tick = async () => {
    await runPayfeSync().catch((error) => console.error('PayFe sync failed:', safeError(error)));
    await fillPastDeposits().catch((error) => console.error('PayFe past deposits failed:', safeError(error)));
  };
  // The first check waits a minute so a restart is not slowed down.
  setTimeout(tick, MINUTE).unref();
  timer = setInterval(tick, TICK_MS);
  timer.unref();
  console.log('PayFe sync started: every 5 minutes, with a 25-hour recheck every hour (check only).');
  return { started: true };
}

// ---------- The PayFe sync page (platform owner only) ----------

const router = express.Router();

async function requirePlatformOwner(req, res, next) {
  try {
    if (await isOwnerRequest(req)) return next();
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Only a grandmaster can see PayFe sync.' });
  } catch (error) {
    console.error('check platform owner failed:', safeError(error));
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

router.use(requireSupervisorAuth, requirePlatformOwner);

function runForPage(row) {
  if (!row) return null;
  let details = null;
  try { details = row.details_json ? JSON.parse(row.details_json) : null; } catch { details = null; }
  return {
    id: Number(row.id),
    kind: row.run_kind,
    windowStartUtc: utcFromDb(row.window_start_utc)?.toISOString() || null,
    windowEndUtc: utcFromDb(row.window_end_utc)?.toISOString() || null,
    startedAt: utcFromDb(row.started_at)?.toISOString() || null,
    finishedAt: utcFromDb(row.finished_at)?.toISOString() || null,
    ok: row.ok === null ? null : Boolean(Number(row.ok)),
    errorCode: row.error_code || null,
    errorMessage: row.error_message || null,
    rowsReceived: toNumber(row.rows_received),
    roomTransactions: toNumber(row.room_transactions),
    inserted: toNumber(row.inserted),
    updated: toNumber(row.updated),
    unchanged: toNumber(row.unchanged),
    statusChanges: details?.statusChanges ?? null,
    startedBy: row.started_by || null,
  };
}

router.get('/status', async (req, res) => {
  try {
    const [runs] = await db.query('SELECT * FROM payfe_sync_runs ORDER BY id DESC LIMIT 20');
    const [[lastOk]] = await db.query('SELECT * FROM payfe_sync_runs WHERE ok = 1 ORDER BY id DESC LIMIT 1');
    const [rooms] = await db.query(
      `SELECT room.id, room.name, room.room_code, COUNT(payfe.reference_id) AS kept_count,
              SUM(payfe.transaction_status = 'Pending') AS pending
       FROM game_rooms room LEFT JOIN payfe_transactions payfe ON payfe.game_room_id = room.id
       WHERE room.is_active = 1 GROUP BY room.id ORDER BY room.id`,
    );
    const earliestStartDate = await earliestRewardsStartDate(db);
    const settings = new Map();
    for (const room of rooms) settings.set(room.id, await getRewardsSetting(db, room.id));
    // Approved players with PayFe deposits but no app login: their deposits count for tiers but
    // cannot earn mission points until they sign up in the app.
    const [noLogin] = await db.query(
      `SELECT membership.game_room_id, COUNT(DISTINCT membership.phone) AS players
       FROM applications membership
       LEFT JOIN customers login ON login.phone = membership.phone
       WHERE membership.status = 'approved' AND login.phone IS NULL
         AND EXISTS (SELECT 1 FROM payfe_transactions payfe
                     WHERE payfe.phone = membership.phone AND payfe.game_room_id = membership.game_room_id)
       GROUP BY membership.game_room_id`,
    );
    const noLoginByRoom = new Map(noLogin.map((row) => [Number(row.game_room_id), Number(row.players)]));
    return res.json({
      success: true,
      earliestStartDate,
      configured: isSyncConfigured(),
      switchedOff: isSyncSwitchedOff(),
      running: Boolean(timer),
      everyMinutes: TICK_MS / MINUTE,
      lastRun: runForPage(runs[0]),
      lastSuccess: runForPage(lastOk),
      runs: runs.map(runForPage),
      rooms: rooms.map((room) => ({
        id: room.id, name: room.name, roomCode: room.room_code, stored: Number(room.kept_count || 0), pending: Number(room.pending || 0),
        rewards: settings.get(room.id),
        playersWithoutLogin: noLoginByRoom.get(Number(room.id)) || 0,
      })),
    });
  } catch (error) {
    console.error('PayFe sync status failed:', safeError(error));
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load PayFe sync.' });
  }
});

router.post('/run', async (req, res) => {
  const result = await runPayfeSync({ manual: true, startedBy: req.user.username || req.user.name || `supervisor ${req.user.id}` });
  if (result.ok) {
    await writeAuditLog(req.user, 'payfe_sync_run', 'payfe_sync', result.runId, {
      received: result.rowsReceived, new: result.inserted, updated: result.updated,
    }).catch((error) => console.error('PayFe sync audit log failed:', safeError(error)));
  }
  return res.status(result.ok || result.skipped ? 200 : 502).json({ success: result.ok, ...result });
});

// ---------- PayFe for rewards, per game room ----------

// The first Eastern day PayFe's successful checks cover from midnight.
async function earliestRewardsStartDate(conn) {
  const [[row]] = await conn.query('SELECT MIN(window_start_utc) AS fromUtc FROM payfe_sync_runs WHERE ok = 1');
  const fromUtc = utcFromDb(row?.fromUtc);
  return fromUtc ? firstFullDay(toEasternWallTime(fromUtc.toISOString())) : null;
}

router.put('/rooms/:roomId/rewards', express.json({ limit: '1kb' }), async (req, res) => {
  const gameRoomId = Number(req.params.roomId);
  const enabled = req.body?.enabled === true;
  const startDate = String(req.body?.startDate || '');
  if (!Number.isSafeInteger(gameRoomId) || gameRoomId < 1) {
    return res.status(400).json({ success: false, code: 'INVALID_ROOM', message: 'Choose a game room.' });
  }
  if (typeof req.body?.enabled !== 'boolean') {
    return res.status(400).json({ success: false, code: 'INVALID_CHOICE', message: 'Say whether PayFe should be used for rewards.' });
  }
  const conn = await db.getConnection();
  let locked = false;
  try {
    const [[room]] = await conn.query('SELECT id, name FROM game_rooms WHERE id = ?', [gameRoomId]);
    if (!room) return res.status(404).json({ success: false, code: 'ROOM_NOT_FOUND', message: 'That game room was not found.' });
    if (enabled) {
      if (!isSyncConfigured()) {
        return res.status(409).json({ success: false, code: 'NOT_CONFIGURED', message: 'PayFe is not connected on this server yet.' });
      }
      if (!DATE_PATTERN.test(startDate) || Number.isNaN(new Date(`${startDate}T00:00:00Z`).getTime())) {
        return res.status(400).json({ success: false, code: 'INVALID_DATE', message: 'Choose the date PayFe should count from.' });
      }
      const earliest = await earliestRewardsStartDate(conn);
      if (!earliest) {
        return res.status(409).json({ success: false, code: 'NO_PAYFE_DATA', message: 'Wait for the first PayFe check before switching rewards over.' });
      }
      if (startDate < earliest) {
        return res.status(400).json({
          success: false, code: 'TOO_EARLY',
          message: `PayFe has full days from ${earliest}. Choose ${earliest} or later, so no day is missed.`,
          earliestStartDate: earliest,
        });
      }
    }

    // The same lock as the PayFe checks, so a check is never half-way through when this changes.
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 60) AS acquired', [LOCK_NAME]);
    if (!Number(lock?.acquired)) {
      return res.status(503).json({ success: false, code: 'BUSY', message: 'A PayFe check is running. Try again in a minute.' });
    }
    locked = true;
    const before = await getRewardsSetting(conn, gameRoomId);
    const updatedBy = req.user.username || req.user.name || `supervisor ${req.user.id}`;
    await conn.beginTransaction();
    try {
      await conn.query(
        `INSERT INTO game_room_payfe_rewards (game_room_id, enabled, start_date, updated_by) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), start_date = COALESCE(VALUES(start_date), start_date),
           updated_by = VALUES(updated_by), full_pass_at = NULL`,
        [gameRoomId, enabled ? 1 : 0, enabled ? startDate : null, updatedBy],
      );
      await writeAuditLog(req.user, enabled ? 'payfe_rewards_on' : 'payfe_rewards_off', 'game_room', gameRoomId, {
        room: room.name, startDate: enabled ? startDate : before.startDate,
      }, conn);
      await conn.commit();
    } catch (error) {
      await conn.rollback();
      throw error;
    }
    // Switched on: count what PayFe already has straight away.
    const applied = enabled ? await applyRewardsSafely(conn, gameRoomId) : null;
    return res.json({ success: true, rewards: await getRewardsSetting(conn, gameRoomId), applied });
  } catch (error) {
    console.error('change PayFe rewards failed:', safeError(error));
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change PayFe rewards.' });
  } finally {
    if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]).catch(() => {});
    conn.release();
  }
});

// ---------- PayFe compared with the CSV uploads ----------

const MAX_COMPARE_DAYS = 62;

function dayRange(query) {
  const from = String(query.from || '');
  const to = String(query.to || '');
  if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to)) return { error: 'Choose a start and end date.' };
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return { error: 'The end date must be on or after the start date.' };
  if ((end - start) / (24 * HOUR) > MAX_COMPARE_DAYS) return { error: `Compare at most ${MAX_COMPARE_DAYS} days at a time.` };
  return { from, to, startSql: `${from} 00:00:00`, endSql: `${to} 23:59:59` };
}

const cents = (value) => Math.round(Number(value || 0) * 100);
const dollars = (value) => Math.round(value) / 100;
const isCompleted = (status) => String(status || '').trim().toLowerCase() === 'completed';

// Pure: lines PayFe sends up with the CSV sends for the same days. The CSV's Transaction ID is
// matched to PayFe's transactionId or referenceId, whichever it turns out to be.
function compareSends(payfeRows, csvRows, memberPhones) {
  const payfe = payfeRows.filter((row) => row.kind === 'payment' && String(row.transaction_type).toLowerCase() === 'send');
  const refunds = payfeRows.filter((row) => row.kind === 'refund');
  const byId = new Map();
  for (const row of payfe) {
    byId.set(String(row.transaction_id), row);
    byId.set(String(row.reference_id), row);
  }
  const matched = new Set();
  const matchedBy = { transactionId: 0, referenceId: 0 };
  const differences = [];
  const csvOnly = [];
  for (const csv of csvRows) {
    const id = String(csv.transaction_id);
    const hit = byId.get(id);
    if (!hit) {
      csvOnly.push({ transactionId: id, phone: csv.phone, occurredAt: csv.occurred_at, amountUsd: Number(csv.transaction_amount), status: csv.transaction_status });
      continue;
    }
    matched.add(hit.reference_id);
    matchedBy[id === String(hit.transaction_id) ? 'transactionId' : 'referenceId'] += 1;
    const notes = [];
    if (cents(csv.transaction_amount) !== cents(hit.amount_usd)) notes.push('amount');
    if (!isCompleted(csv.transaction_status) !== !isCompleted(hit.transaction_status)) notes.push('status');
    if (String(csv.phone) !== String(hit.phone)) notes.push('phone');
    if (notes.length) {
      differences.push({
        transactionId: id, referenceId: hit.reference_id, notes,
        csv: { amountUsd: Number(csv.transaction_amount), status: csv.transaction_status, phone: csv.phone },
        payfe: { amountUsd: Number(hit.amount_usd), netAmountUsd: toNumber(hit.net_amount_usd), status: hit.transaction_status, phone: hit.phone },
      });
    }
  }
  const payfeOnly = payfe.filter((row) => !matched.has(row.reference_id)).map((row) => ({
    transactionId: row.transaction_id, referenceId: row.reference_id, phone: row.phone, occurredAt: row.occurred_at,
    amountUsd: Number(row.amount_usd), netAmountUsd: toNumber(row.net_amount_usd), status: row.transaction_status,
    registered: memberPhones.has(String(row.phone)),
  }));

  const completed = payfe.filter((row) => isCompleted(row.transaction_status));
  const completedMembers = completed.filter((row) => memberPhones.has(String(row.phone)));
  const csvCompleted = csvRows.filter((row) => isCompleted(row.transaction_status));
  const sum = (rows, field) => dollars(rows.reduce((total, row) => total + cents(row[field]), 0));
  return {
    payfe: {
      sends: payfe.length,
      completed: completed.length,
      pending: payfe.filter((row) => String(row.transaction_status).toLowerCase() === 'pending').length,
      failed: payfe.filter((row) => !isCompleted(row.transaction_status) && String(row.transaction_status).toLowerCase() !== 'pending').length,
      grossUsd: sum(completed, 'amount_usd'),
      feesUsd: sum(completed, 'fee_usd'),
      netUsd: sum(completed, 'net_amount_usd'),
      registeredPlayersNetUsd: sum(completedMembers, 'net_amount_usd'),
      unregisteredSends: completed.length - completedMembers.length,
      players: new Set(completed.map((row) => String(row.phone))).size,
      refunds: refunds.length,
      refundsUsd: sum(refunds, 'amount_usd'),
    },
    csv: {
      sends: csvRows.length,
      completed: csvCompleted.length,
      amountUsd: sum(csvCompleted, 'transaction_amount'),
    },
    matching: { matched: matched.size, matchedBy, differences, payfeOnly, csvOnly },
  };
}

router.get('/compare', async (req, res) => {
  const range = dayRange(req.query);
  if (range.error) return res.status(400).json({ success: false, code: 'INVALID_DATES', message: range.error });
  const gameRoomId = Number(req.query.roomId);
  if (!Number.isSafeInteger(gameRoomId) || gameRoomId < 1) {
    return res.status(400).json({ success: false, code: 'INVALID_ROOM', message: 'Choose a game room.' });
  }
  try {
    const [[room]] = await db.query('SELECT id, name, room_code FROM game_rooms WHERE id = ?', [gameRoomId]);
    if (!room) return res.status(404).json({ success: false, code: 'ROOM_NOT_FOUND', message: 'That game room was not found.' });
    const [payfeRows] = await db.query(
      `SELECT reference_id, transaction_id, phone, transaction_type, kind, transaction_status, amount_usd, fee_usd,
              net_amount_usd, DATE_FORMAT(occurred_at_eastern, '%Y-%m-%d %H:%i:%s') AS occurred_at
       FROM payfe_transactions WHERE game_room_id = ? AND occurred_at_eastern BETWEEN ? AND ?
       ORDER BY occurred_at_eastern`,
      [gameRoomId, range.startSql, range.endSql],
    );
    // Game room sends from the CSV upload (not the ones PayFe rewards added).
    const [csvRows] = await db.query(
      `SELECT transaction_id, phone, transaction_amount, transaction_status,
              DATE_FORMAT(transaction_datetime, '%Y-%m-%d %H:%i:%s') AS occurred_at
       FROM transactions WHERE game_room_id = ? AND source = 'csv' AND transaction_type = 'send' AND NULLIF(TRIM(gr_name), '') IS NOT NULL
         AND transaction_datetime BETWEEN ? AND ? ORDER BY transaction_datetime`,
      [gameRoomId, range.startSql, range.endSql],
    );
    const [members] = await db.query(
      "SELECT phone FROM applications WHERE game_room_id = ? AND status = 'approved'",
      [gameRoomId],
    );
    const [[coverage]] = await db.query(
      `SELECT MIN(window_start_utc) AS fromUtc, MAX(window_end_utc) AS toUtc FROM payfe_sync_runs WHERE ok = 1`,
    );
    const comparison = compareSends(payfeRows, csvRows, new Set(members.map((row) => String(row.phone))));
    return res.json({
      success: true,
      room: { id: room.id, name: room.name, roomCode: room.room_code },
      from: range.from,
      to: range.to,
      payfeCoverage: {
        fromUtc: utcFromDb(coverage?.fromUtc)?.toISOString() || null,
        toUtc: utcFromDb(coverage?.toUtc)?.toISOString() || null,
      },
      ...comparison,
    });
  } catch (error) {
    console.error('PayFe compare failed:', safeError(error));
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to compare PayFe with the CSV.' });
  }
});

router.get('/transactions', async (req, res) => {
  const gameRoomId = Number(req.query.roomId);
  if (!Number.isSafeInteger(gameRoomId) || gameRoomId < 1) {
    return res.status(400).json({ success: false, code: 'INVALID_ROOM', message: 'Choose a game room.' });
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  try {
    const [rows] = await db.query(
      `SELECT payfe.reference_id, payfe.transaction_id, payfe.phone, payfe.transaction_type, payfe.kind,
              payfe.refund_of_reference_id, payfe.transaction_status, payfe.previous_status, payfe.amount_usd,
              payfe.fee_usd, payfe.net_amount_usd, DATE_FORMAT(payfe.occurred_at_eastern, '%Y-%m-%d %H:%i:%s') AS occurred_at,
              (membership.phone IS NOT NULL) AS registered
       FROM payfe_transactions payfe
       LEFT JOIN applications membership ON membership.phone = payfe.phone AND membership.game_room_id = payfe.game_room_id
         AND membership.status = 'approved'
       WHERE payfe.game_room_id = ? ORDER BY payfe.occurred_at_utc DESC LIMIT ?`,
      [gameRoomId, limit],
    );
    return res.json({
      success: true,
      transactions: rows.map((row) => ({
        referenceId: row.reference_id,
        transactionId: row.transaction_id,
        phone: row.phone,
        type: row.transaction_type,
        kind: row.kind,
        refundOfReferenceId: row.refund_of_reference_id,
        status: row.transaction_status,
        previousStatus: row.previous_status,
        amountUsd: toNumber(row.amount_usd),
        feeUsd: toNumber(row.fee_usd),
        netAmountUsd: toNumber(row.net_amount_usd),
        occurredAt: row.occurred_at,
        registered: Boolean(Number(row.registered)),
      })),
    });
  } catch (error) {
    console.error('PayFe transactions failed:', safeError(error));
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load PayFe transactions.' });
  }
});

module.exports = {
  router,
  runPayfeSync,
  safeError,
  startPayfeSync,
  chooseWindow,
  compareSends,
  linkStoredRefunds,
  isSyncConfigured,
  isSyncSwitchedOff,
  PLAIN_ERRORS,
};
