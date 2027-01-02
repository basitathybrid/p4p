// Damian's rule of 2026-12-31: an account without a load (a completed deposit to the game room) for
// 30 days is disabled. The player keeps only the messenger and claiming points until they load again. Nothing is stored
// about being disabled: it follows from the last load, so a new load opens the account by itself, and
// nothing a player does in the app can.
//
// The 30 days start at the latest of:
//   - the last load to this room (a refunded one does not count),
//   - the day the player signed up (the owner, 2026-12-31: also for who never loaded, whenever they were approved),
//   - the moment a master account opened it by hand.
// Leaving the room and coming back does not start them again (account_clocks.counts_from_utc).
// Only where PayFe's deposits count: elsewhere we could not see that somebody loaded. And while PayFe cannot
// be asked nobody new is disabled: their load may be one we have not seen yet.
// This file knows only the database, because the sign-in check (auth.js) needs it.
const db = require('./db');

const DISABLE_DAYS = 30;
const FEATURE = 'disable_inactive';
const DAY_MS = 86400000;
const UNSEEN_MS = 3600000;

// When player `a` (applications) last loaded, UTC. NULL: never. The old uploaded list keeps US Eastern time.
const NONE = "CAST('1000-01-01' AS DATETIME)";
const LAST_LOAD_SQL = `NULLIF(GREATEST(
  COALESCE((SELECT MAX(p.occurred_at_utc) FROM payfe_transactions p
    WHERE p.phone = a.phone AND p.game_room_id = a.game_room_id AND p.kind = 'payment' AND LOWER(p.transaction_type) = 'send'
      AND LOWER(TRIM(p.transaction_status)) = 'completed' AND NULLIF(TRIM(p.gr_name), '') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM payfe_transactions refund WHERE refund.refund_of_reference_id = p.reference_id
        AND refund.kind = 'refund' AND LOWER(refund.transaction_status) = 'completed')), ${NONE}),
  COALESCE((SELECT MAX(past.occurred_at_utc) FROM payfe_past_deposits past
    WHERE past.phone = a.phone AND past.game_room_id = a.game_room_id AND past.refunded = 0
      AND NOT EXISTS (SELECT 1 FROM payfe_transactions same WHERE same.game_room_id = past.game_room_id AND same.transaction_id = past.transaction_id
        AND same.kind = 'refund' AND LOWER(same.transaction_status) = 'completed')), ${NONE}),
  COALESCE((SELECT MAX(t.transaction_datetime) + INTERVAL 5 HOUR FROM transactions t
    WHERE t.phone = a.phone AND t.game_room_id = a.game_room_id AND t.transaction_type = 'send'
      AND LOWER(TRIM(t.transaction_status)) = 'completed' AND NULLIF(TRIM(t.gr_name), '') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM payfe_transactions same WHERE same.transaction_id = t.transaction_id AND same.game_room_id = t.game_room_id)
      AND NOT EXISTS (SELECT 1 FROM payfe_past_deposits same WHERE same.transaction_id = t.transaction_id AND same.game_room_id = t.game_room_id)), ${NONE})
), ${NONE})`;

const RULE_ON_SQL = `(EXISTS (SELECT 1 FROM game_room_payfe_rewards payfe WHERE payfe.game_room_id = a.game_room_id AND payfe.enabled = 1)
  AND NOT EXISTS (SELECT 1 FROM game_room_features rule WHERE rule.game_room_id = a.game_room_id AND rule.feature_key = '${FEATURE}' AND rule.enabled = 0))`;

const iso = (sql) => `DATE_FORMAT(${sql}, '%Y-%m-%dT%H:%i:%sZ')`;
const ROWS_SQL = `SELECT a.phone, ${RULE_ON_SQL} AS rule_on, ${iso(LAST_LOAD_SQL)} AS last_load,
    ${iso('COALESCE(clock.counts_from_utc, a.signed_up_at_utc, a.submitted_at)')} AS counts_from, ${iso('clock.opened_at_utc')} AS opened_at,
    (SELECT ${iso('seen.window_end_utc')} FROM payfe_sync_runs seen WHERE seen.ok = 1 AND seen.run_kind <> 'manual' ORDER BY seen.id DESC LIMIT 1) AS seen_until
  FROM applications a LEFT JOIN account_clocks clock ON clock.phone = a.phone AND clock.game_room_id = a.game_room_id
  WHERE a.game_room_id = ? AND a.status = 'approved' AND a.left_at IS NULL`;

// Pure: one player's account. `disablesAt` null: the rule is off in this room. `seenUntil`: we know PayFe's
// deposits up to then.
function decide({ ruleOn, lastLoad, countsFrom, openedAt, seenUntil }, now = new Date()) {
  const times = [lastLoad, countsFrom, openedAt].filter(Boolean).map((value) => Date.parse(value)).filter(Number.isFinite);
  if (!ruleOn || !times.length) return { disabled: false, disablesAt: null, lastLoadAt: lastLoad || null };
  const ends = Math.max(...times) + DISABLE_DAYS * DAY_MS;
  const seen = Date.parse(seenUntil);
  const until = now.getTime() - seen > UNSEEN_MS ? seen : now.getTime();
  return { disabled: ends <= until, disablesAt: new Date(ends).toISOString(), lastLoadAt: lastLoad || null };
}

const fromRow = (row, now) => decide({ ruleOn: Boolean(Number(row.rule_on)), lastLoad: row.last_load, countsFrom: row.counts_from, openedAt: row.opened_at, seenUntil: row.seen_until }, now);

// An approved player's account in one room. Someone who is not an approved member is not disabled:
// other checks keep them out.
async function accountOf(phone, gameRoomId, conn = db, now = new Date()) {
  const [[row]] = await conn.query(`${ROWS_SQL} AND a.phone = ?`, [gameRoomId, phone]);
  return row ? fromRow(row, now) : { disabled: false, disablesAt: null, lastLoadAt: null };
}

// Everyone's in a room, by phone.
async function accountsOf(gameRoomId, conn = db, now = new Date()) {
  const [rows] = await conn.query(ROWS_SQL, [gameRoomId]);
  return new Map(rows.map((row) => [row.phone, fromRow(row, now)]));
}

// The start of a member's first 30 days is kept once: when the staff approve them, or before they leave
// the room. So asking to join again gives no new 30 days.
async function keepClock(conn, phone, gameRoomId) {
  await conn.query(
    `INSERT INTO account_clocks (phone, game_room_id, counts_from_utc)
     SELECT a.phone, a.game_room_id, COALESCE(a.signed_up_at_utc, a.submitted_at) FROM applications a WHERE a.phone = ? AND a.game_room_id = ?
     ON DUPLICATE KEY UPDATE counts_from_utc = COALESCE(account_clocks.counts_from_utc, VALUES(counts_from_utc))`,
    [phone, gameRoomId],
  );
}

module.exports = { DISABLE_DAYS, FEATURE, LAST_LOAD_SQL, accountOf, accountsOf, decide, keepClock };
