// PayFe rewards: when the platform owner switches it on for a game room, PayFe's transactions
// count for tiers, points and missions from a start date (US Eastern), instead of the CSV upload.
//
// How: after each PayFe check, the room's PayFe payments from registered players are written
// into the transactions table, the same table the CSV upload fills, marked source 'payfe'.
// A send counts at the full amount the player sent, before PayFe's fees (Damian, 2027-01-01: $100 sent
// had counted as $99.93 and missed the $100 rewards). Deposits made before the room's before_fees_from
// keep the after-fee amount they were counted at. A refunded payment is marked 'Refunded' so it stops counting. Everything
// that reads transactions (tiers, missions, the player's history, staff pages) keeps working.
// CSV rows dated on or after the start date are not imported for that room, so nothing counts
// twice; totals from before the start date stay as they are.

// Looked up at call time, so tests can stand in for the tier and mission update.
const transactionService = require('./transactionService');
const { whileFrozenSql } = require('./roomOwner');

const TRANSACTION_TYPES = new Set(['buy', 'send', 'receive', 'sell']);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const REFUNDED = 'Refunded';

const cents = (value) => (value === null || value === undefined || value === '' ? null : Math.round(Number(value) * 100));
// When the player signed up for the game room, in UTC (older rows fall back to submitted_at).
const SIGNED_UP_SQL = 'COALESCE(membership.signed_up_at_utc, membership.submitted_at)';

const isCompleted = (status) => String(status || '').trim().toLowerCase() === 'completed';

function startOfDay(startDate) {
  return `${startDate} 00:00:00`;
}

async function getRewardsSetting(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT enabled, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, updated_by,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM game_room_payfe_rewards WHERE game_room_id = ?`,
    [gameRoomId],
  );
  return {
    enabled: Boolean(Number(row?.enabled)),
    startDate: row?.start_date || null,
    updatedBy: row?.updated_by || null,
    updatedAt: row?.updated_at || null,
  };
}

// The first US Eastern day PayFe checks cover from its first minute: the start date can be no
// earlier, or the days before PayFe's first check would count from neither source.
function firstFullDay(firstWindowStartEastern) {
  if (!firstWindowStartEastern) return null;
  const [date, time] = String(firstWindowStartEastern).split(' ');
  if (!DATE_PATTERN.test(date)) return null;
  if (!time || time === '00:00:00') return date;
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

// Pure: what to write into transactions. `payfeRows` are the room's PayFe payments from
// registered players since the start date; `existing` maps transaction_id to the stored row;
// `refundedTransactionIds` are payments PayFe has refunded.
function planRewardWrites(payfeRows, existing, refundedTransactionIds = new Set()) {
  const inserts = [];
  const updates = [];
  for (const row of payfeRows) {
    const type = String(row.transaction_type || '').toLowerCase();
    if (!TRANSACTION_TYPES.has(type)) continue;
    const beforeFees = cents(row.amount_usd);
    const isAfterFees = type === 'send' && !Number(row.counts_before_fees);
    const counted = isAfterFees ? cents(row.net_amount_usd ?? row.amount_usd) : beforeFees;
    if (counted === null) continue;
    const wanted = {
      transactionId: String(row.transaction_id),
      phone: String(row.phone),
      type,
      occurredAt: row.occurred_at,
      amountUsd: counted / 100,
      amountBeforeFeesUsd: beforeFees === null ? null : beforeFees / 100,
      amountSats: row.amount_sats === null || row.amount_sats === undefined ? null : String(row.amount_sats),
      status: refundedTransactionIds.has(String(row.transaction_id)) ? REFUNDED : String(row.transaction_status),
      system: row.transaction_system || null,
      grName: row.gr_name || null,
      referenceId: String(row.reference_id),
    };
    const stored = existing.get(wanted.transactionId);
    if (!stored) {
      inserts.push(wanted);
      continue;
    }
    // A row from another player or of another type under the same ID is left alone.
    if (String(stored.phone) !== wanted.phone || String(stored.transaction_type).toLowerCase() !== type) continue;
    const changed = cents(stored.transaction_amount) !== counted
      || String(stored.transaction_status) !== wanted.status
      || stored.source !== 'payfe';
    if (changed) {
      updates.push({ ...wanted, previousStatus: stored.transaction_status, previousSource: stored.source });
    }
  }
  return { inserts, updates };
}

// Brings one room's transactions up to date with PayFe and refreshes the players affected.
// Runs inside the caller's database transaction.
// Usually only the PayFe transactions flagged as changed since the last pass are worked on
// (with every row sharing their transaction ID, so a refund brings its payment). A full pass
// over everything since the start date runs when the room has just switched on or the start
// date changed, once a day as a safety net, or when asked ({ full: true }). Flags are cleared
// in the same database transaction, so a failed pass leaves them for the next check.
async function applyPayfeRewards(conn, gameRoomId, { full = false } = {}) {
  const setting = await getRewardsSetting(conn, gameRoomId);
  const result = { enabled: setting.enabled, inserted: 0, updated: 0, players: 0 };
  if (!setting.enabled || !setting.startDate) return result;
  const from = startOfDay(setting.startDate);

  const [[due]] = await conn.query(
    `SELECT full_pass_at IS NULL OR full_pass_at < UTC_TIMESTAMP() - INTERVAL 1 DAY AS full_due
     FROM game_room_payfe_rewards WHERE game_room_id = ?`,
    [gameRoomId],
  );
  const fullPass = full || Boolean(Number(due?.full_due ?? 1));
  result.mode = fullPass ? 'full' : 'changes';

  // Locking the flagged rows makes an approval that flags them meanwhile wait for this pass,
  // so its flag is set again afterwards instead of being cleared unseen.
  let changedIds = null;
  if (fullPass) {
    await conn.query('SELECT reference_id FROM payfe_transactions WHERE game_room_id = ? FOR UPDATE', [gameRoomId]);
  } else {
    const [flagged] = await conn.query(
      'SELECT DISTINCT transaction_id FROM payfe_transactions WHERE game_room_id = ? AND rewards_pending = 1 FOR UPDATE',
      [gameRoomId],
    );
    changedIds = flagged.map((row) => String(row.transaction_id));
    if (!changedIds.length) return result;
  }
  const onlyChanged = (column) => (changedIds ? ` AND ${column} IN (?)` : '');
  const changedParams = changedIds ? [changedIds] : [];
  const finish = async () => {
    if (fullPass) {
      await conn.query('UPDATE payfe_transactions SET rewards_pending = 0 WHERE game_room_id = ? AND rewards_pending = 1', [gameRoomId]);
      await conn.query('UPDATE game_room_payfe_rewards SET full_pass_at = UTC_TIMESTAMP() WHERE game_room_id = ?', [gameRoomId]);
    } else {
      await conn.query('UPDATE payfe_transactions SET rewards_pending = 0 WHERE game_room_id = ? AND transaction_id IN (?)', [gameRoomId, changedIds]);
    }
  };

  const [payfeRows] = await conn.query(
    `SELECT payfe.reference_id, payfe.transaction_id, payfe.phone, payfe.transaction_type, payfe.transaction_status,
            payfe.transaction_system, payfe.gr_name, payfe.amount_usd, payfe.amount_sats, payfe.net_amount_usd,
            payfe.occurred_at_utc >= room.before_fees_from AS counts_before_fees,
            DATE_FORMAT(payfe.occurred_at_eastern, '%Y-%m-%d %H:%i:%s') AS occurred_at
     FROM payfe_transactions payfe
     JOIN game_room_payfe_rewards room ON room.game_room_id = payfe.game_room_id
     JOIN applications membership ON membership.phone = payfe.phone AND membership.game_room_id = payfe.game_room_id
       AND membership.status = 'approved'
     WHERE payfe.game_room_id = ? AND payfe.kind = 'payment' AND payfe.occurred_at_eastern >= ?
       AND payfe.occurred_at_utc >= ${SIGNED_UP_SQL}
       AND NOT ${whileFrozenSql('payfe.game_room_id', 'payfe.occurred_at_utc')}${onlyChanged('payfe.transaction_id')}
     ORDER BY payfe.occurred_at_utc`,
    [gameRoomId, from, ...changedParams],
  );
  // Per player: the dates of deposits that count now, and the deposits that counted before
  // this step but no longer do (refunded, failed after completing, or made before sign-up),
  // so missions can follow.
  const touched = new Map();
  const player = (phone) => {
    if (!touched.has(phone)) touched.set(phone, { dates: [], lost: [] });
    return touched.get(phone);
  };

  // Full pass: PayFe transactions already given to a player but made before they signed up
  // (for example after a rejected player applied again) are taken out.
  let removedBeforeSignup = 0;
  if (fullPass) {
    const [early] = await conn.query(
      `SELECT tx.transaction_id, tx.phone, tx.transaction_type, tx.transaction_status,
              DATE_FORMAT(tx.transaction_datetime, '%Y-%m-%d %H:%i:%s') AS occurred_at
       FROM transactions tx
       JOIN payfe_transactions payfe ON payfe.reference_id = tx.payfe_reference_id
       JOIN applications membership ON membership.phone = tx.phone AND membership.game_room_id = tx.game_room_id
       WHERE tx.game_room_id = ? AND tx.source = 'payfe' AND payfe.occurred_at_utc < ${SIGNED_UP_SQL}`,
      [gameRoomId],
    );
    for (const row of early) {
      await conn.query('DELETE FROM transactions WHERE game_room_id = ? AND transaction_id = ?', [gameRoomId, row.transaction_id]);
      const entry = player(row.phone);
      if (String(row.transaction_type).toLowerCase() === 'send' && isCompleted(row.transaction_status)) {
        entry.lost.push({ transactionId: String(row.transaction_id), occurredAt: row.occurred_at, status: row.transaction_status, reason: 'before_signup' });
      }
    }
    removedBeforeSignup = early.length;
  }
  if (removedBeforeSignup) result.removedBeforeSignup = removedBeforeSignup;

  if (!payfeRows.length && !touched.size) {
    await finish();
    return result;
  }

  const [refunds] = await conn.query(
    `SELECT DISTINCT original.transaction_id
     FROM payfe_transactions refund
     JOIN payfe_transactions original ON original.reference_id = refund.refund_of_reference_id
     WHERE refund.game_room_id = ? AND refund.kind = 'refund' AND LOWER(refund.transaction_status) = 'completed'${onlyChanged('original.transaction_id')}`,
    [gameRoomId, ...changedParams],
  );
  const ids = [...new Set(payfeRows.map((row) => String(row.transaction_id)))];
  const [storedRows] = ids.length
    ? await conn.query(
      `SELECT transaction_id, phone, transaction_type, transaction_amount, transaction_status, source
       FROM transactions WHERE game_room_id = ? AND transaction_id IN (?)`,
      [gameRoomId, ids],
    )
    : [[]];
  const plan = planRewardWrites(
    payfeRows,
    new Map(storedRows.map((row) => [String(row.transaction_id), row])),
    new Set(refunds.map((row) => String(row.transaction_id))),
  );

  const touch = (row) => {
    const entry = player(row.phone);
    if (isCompleted(row.status)) entry.dates.push(row.occurredAt);
    else if (row.type === 'send' && isCompleted(row.previousStatus)) {
      entry.lost.push({ transactionId: row.transactionId, occurredAt: row.occurredAt, status: row.status });
    }
  };
  for (const row of plan.inserts) {
    await conn.query(
      `INSERT INTO transactions
        (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_amount_sats,
         transaction_status, transaction_system, gr_name, game_room_id, source, amount_before_fees, payfe_reference_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'payfe', ?, ?)`,
      [row.transactionId, row.phone, row.type, row.occurredAt, row.amountUsd, row.amountSats, row.status, row.system,
        row.grName, gameRoomId, row.amountBeforeFeesUsd, row.referenceId],
    );
    touch(row);
  }
  for (const row of plan.updates) {
    await conn.query(
      `UPDATE transactions SET transaction_amount = ?, transaction_amount_sats = ?, transaction_status = ?,
         source = 'payfe', amount_before_fees = ?, payfe_reference_id = ?
       WHERE game_room_id = ? AND transaction_id = ?`,
      [row.amountUsd, row.amountSats, row.status, row.amountBeforeFeesUsd, row.referenceId, gameRoomId, row.transactionId],
    );
    touch(row);
  }
  const missionsRemoved = [];
  let noLoginPlayers = 0;
  for (const [phone, { dates, lost }] of touched) {
    const refreshed = await transactionService.refreshPlayerRewards(conn, phone, gameRoomId, { transactionDates: dates, lostTransactions: lost });
    if (refreshed?.missionsSkippedNoLogin) noLoginPlayers += 1;
    for (const removed of refreshed?.revokedMissions || []) {
      missionsRemoved.push({ ...removed, phone, transactionIds: lost.map((item) => item.transactionId) });
    }
  }
  await finish();
  return {
    ...result, inserted: plan.inserts.length, updated: plan.updates.length, players: touched.size,
    ...(missionsRemoved.length ? { missionsRemoved } : {}),
    ...(noLoginPlayers ? { noLoginPlayers } : {}),
  };
}

// A player just approved: flag their PayFe transactions so the next check gives them rewards
// (their deposits did not change, so they would not be picked up otherwise).
async function flagPlayerForPayfeRewards(executor, phone, gameRoomId) {
  await executor.query(
    'UPDATE payfe_transactions SET rewards_pending = 1 WHERE phone = ? AND game_room_id = ?',
    [phone, gameRoomId],
  );
}

module.exports = {
  REFUNDED,
  applyPayfeRewards,
  flagPlayerForPayfeRewards,
  firstFullDay,
  getRewardsSetting,
  planRewardWrites,
  startOfDay,
};
