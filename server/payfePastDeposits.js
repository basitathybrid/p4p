// Deposits from before this server's PayFe sync began, for one thing only: the $25 that unlocks
// free rewards (bonusRules.js). They sit in their own table, payfe_past_deposits, so they can
// never become points, cashback, tiers or missions: those count from the sign-up on.
//
// After each PayFe check this asks PayFe for older weeks, oldest first, one week at a time, until
// each game room has caught up with today. payfe_past_progress remembers how far a room is, so a
// restart or a PayFe problem continues where it stopped, and a new game room is filled in too.
const db = require('./db');
const { fetchReport, formatPayfeUtc } = require('./payfeClient');
const { processReport } = require('./payfeReport');
const { loadMovedPhones } = require('./movedPhones');

// PayFe's own report starts on October 15, 2026.
const FIRST_DAY = Date.parse('2026-10-01T00:00:00Z');
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LOCK_NAME = 'p4p:payfe-past-deposits';
const BUDGET_MS = 90 * 1000;

const ROOMS_SQL = `SELECT room.id, room.room_code, DATE_FORMAT(progress.next_from_utc, '%Y-%m-%dT%H:%i:%sZ') AS next_from
  FROM game_rooms room LEFT JOIN payfe_past_progress progress ON progress.game_room_id = room.id
  WHERE (room.is_active = 1 OR room.delete_after IS NULL) AND progress.finished_at IS NULL ORDER BY room.id`;

async function saveWeek(conn, room, rows, end, finished) {
  const ids = [...new Set(rows.filter((row) => row && row.isFee !== true && row.transactionId).map((row) => String(row.transactionId).trim()))];
  // Payments of earlier weeks, so a refund on one of them is recognised.
  const [stored] = ids.length
    ? await conn.query('SELECT transaction_id, reference_id, phone FROM payfe_past_deposits WHERE game_room_id = ? AND transaction_id IN (?)', [room.id, ids]) : [[]];
  const sends = new Map(stored.map((row) => [row.transaction_id, { referenceId: row.reference_id, phone: row.phone }]));
  const completed = processReport(rows, { roomCode: String(room.room_code), storedSends: sends }).transactions.filter((item) => item.completed);
  // As in the sync: another row on a payment's ID is its refund, not a second payment.
  const isRefund = (item) => item.kind === 'refund' || (sends.has(item.transactionId) && sends.get(item.transactionId).referenceId !== item.referenceId);
  const deposits = completed.filter((item) => item.type === 'send' && !isRefund(item));
  if (deposits.length) {
    const phoneNow = await loadMovedPhones(conn, room.id);
    await conn.query(
      'INSERT IGNORE INTO payfe_past_deposits (reference_id, transaction_id, game_room_id, phone, amount_usd, occurred_at_utc) VALUES ?',
      [deposits.map((item) => [item.referenceId, item.transactionId, room.id, phoneNow(item.phone, item.occurredAtUtc), item.amountUsd, item.occurredAtUtc])],
    );
  }
  const refunded = completed.filter(isRefund).map((item) => item.transactionId);
  if (refunded.length) await conn.query('UPDATE payfe_past_deposits SET refunded = 1 WHERE game_room_id = ? AND transaction_id IN (?)', [room.id, refunded]);
  await conn.query(
    `INSERT INTO payfe_past_progress (game_room_id, next_from_utc, finished_at) VALUES (?, ?, IF(?, UTC_TIMESTAMP(), NULL))
     ON DUPLICATE KEY UPDATE next_from_utc = VALUES(next_from_utc), finished_at = VALUES(finished_at)`,
    [room.id, formatPayfeUtc(end), finished ? 1 : 0],
  );
}

// Returns { ok, weeks, finished }. A PayFe problem stops it until the next check.
async function fillPastDeposits({ env = process.env, now = new Date(), fetch, budgetMs = BUDGET_MS } = {}) {
  const started = Date.now();
  const conn = await db.getConnection();
  let weeks = 0;
  try {
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 0) AS acquired', [LOCK_NAME]);
    if (!Number(lock?.acquired)) return { ok: false, code: 'BUSY', weeks, finished: false };
    try {
      do {
        const [rooms] = await conn.query(ROOMS_SQL);
        if (!rooms.length) return { ok: true, weeks, finished: true };
        const from = (room) => (room.next_from ? Date.parse(room.next_from) : FIRST_DAY);
        const start = Math.min(...rooms.map(from));
        const end = Math.min(start + WEEK_MS, now.getTime());
        const report = await fetchReport(
          { startDateTime: formatPayfeUtc(new Date(start)), endDateTime: formatPayfeUtc(new Date(end)) },
          { env, ...(fetch ? { fetch } : {}) },
        );
        if (!report.ok) return { ok: false, code: report.code, weeks, finished: false };
        await conn.beginTransaction();
        try {
          for (const room of rooms.filter((item) => from(item) === start)) await saveWeek(conn, room, report.rows, new Date(end), end >= now.getTime());
          await conn.commit();
        } catch (error) {
          await conn.rollback();
          throw error;
        }
        weeks += 1;
      } while (Date.now() - started < budgetMs);
      return { ok: true, weeks, finished: false };
    } finally {
      await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]).catch(() => {});
    }
  } finally {
    conn.release();
  }
}

module.exports = { FIRST_DAY, fillPastDeposits };
