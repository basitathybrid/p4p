const db = require('./db');
const { writeAuditLog } = require('./auditLog');
const { creditTransactionMissions, hasAppLogin, revokeTransactionMissions } = require('./missionService');
const { monthKey, monthStartWall, getWelcomeWindow, welcomeCounts, COUNTED_DEPOSIT_SQL } = require('./tierMonth');
const { refreshPlayerCashback } = require('./cashbackService');
const { DEFAULT_THRESHOLDS, getTierThresholds, tierForVolume: calculateTier } = require('./tierService');
const { createTierChangeNotification } = require('./notificationService');
const { isWelcomeMonthActive } = require('./tierWelcome');
const { toEasternWallTime } = require('./easternTime');

const TRANSACTION_TYPES = new Set(['buy', 'send', 'receive', 'sell']);
const REQUIRED_HEADERS = [
  ['phonenumber', 'Phone Number'],
  ['transactioniduniqueid', 'Transaction ID (Unique ID)'],
  ['transactiontype', 'Transaction Type'],
  ['transactiondatetime', 'Transaction Date/Time'],
  ['transactionamountusd', 'Transaction Amount (USD)'],
  ['transactionamountsats', 'Transaction Amount (SATS)'],
  ['transactionstatus', 'Transaction Status'],
  ['transactionsystem', 'Transaction System'],
  ['grname', 'GR Name'],
];

function parseCsv(csv) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];

    if (character === '"') {
      if (quoted && csv[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && csv[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  if (field || row.length) {
    row.push(field);
    if (row.some((value) => value.trim() !== '')) rows.push(row);
  }

  return rows;
}

function normalizeHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseAmount(value) {
  const normalized = String(value || '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Number(normalized);
}

function parseSats(value) {
  const normalized = String(value || '').replace(/[,\s]/g, '');
  if (!/^\d{1,20}$/.test(normalized)) return null;
  return normalized;
}

// P3M times are US Eastern; stored as Eastern wall-clock time whatever the server's time zone.
function parseTransactionDate(value) {
  return toEasternWallTime(value);
}

function tierForVolume(volume) {
  return calculateTier(volume, DEFAULT_THRESHOLDS);
}

function mapRow(headers, values, rowNumber) {
  const row = Object.fromEntries(headers.map((header, index) => [header, String(values[index] || '').trim()]));
  const transactionType = row.transactiontype.toLowerCase();
  const amount = parseAmount(row.transactionamountusd);
  const amountSats = parseSats(row.transactionamountsats);
  const transactionDate = parseTransactionDate(row.transactiondatetime);

  if (
    !row.phonenumber ||
    !row.transactioniduniqueid ||
    !TRANSACTION_TYPES.has(transactionType) ||
    amount === null ||
    amountSats === null ||
    !transactionDate ||
    !row.transactionstatus ||
    !row.transactionsystem ||
    !row.grname
  ) {
    return { rowNumber, error: 'Missing or invalid required field.' };
  }

  return {
    rowNumber,
    phone: row.phonenumber,
    transactionId: row.transactioniduniqueid,
    transactionType,
    transactionDate,
    amount,
    amountSats,
    status: row.transactionstatus,
    transactionSystem: row.transactionsystem,
    grName: row.grname,
  };
}

// Only completed transactions are counted: pending, failed and refunded ones stay in the
// player's history but not in the totals.
const COMPLETED_SQL = "LOWER(TRIM(transaction_status)) = 'completed'";

// Works out a player's totals, tier (from this month's deposits, or Welcome Month's) and cashback from their stored transactions, tells them when the tier
// changes, and credits transaction missions for the days given. Used by the CSV upload and by
// PayFe rewards, so both count the same way.
async function refreshPlayerRewards(conn, phone, gameRoomId, { thresholds, transactionDates = [], lostTransactions = [] } = {}) {
  const tiers = thresholds || await getTierThresholds(conn, gameRoomId);
  const month = monthKey();
  const welcome = await getWelcomeWindow(conn, gameRoomId);
  // Outside Welcome Month and the time its tier is kept, an empty window counts nothing.
  const welcomeWindow = welcomeCounts(welcome, month) ? welcome.window : [monthStartWall(month), monthStartWall(month)];
  const [[before]] = await conn.query('SELECT month_key FROM customer_usage WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
  await conn.query(
    `INSERT INTO customer_usage (phone, game_room_id, lifetime_transaction_volume, month_volume, welcome_volume, transaction_count, last_activity_at, buy_total, send_total, receive_total, sell_total, reward_tier, month_key)
     SELECT phone, game_room_id,
       COALESCE(SUM(CASE WHEN transaction_type = 'send' AND ${COMPLETED_SQL} AND NULLIF(TRIM(gr_name), '') IS NOT NULL THEN transaction_amount ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN transaction_datetime >= ? AND ${COUNTED_DEPOSIT_SQL} THEN transaction_amount ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN transaction_datetime >= ? AND transaction_datetime < ? AND ${COUNTED_DEPOSIT_SQL} THEN transaction_amount ELSE 0 END), 0),
       COUNT(CASE WHEN ${COMPLETED_SQL} THEN 1 END), MAX(transaction_datetime),
       COALESCE(SUM(CASE WHEN transaction_type = 'buy' AND ${COMPLETED_SQL} THEN transaction_amount ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN transaction_type = 'send' AND ${COMPLETED_SQL} THEN transaction_amount ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN transaction_type = 'receive' AND ${COMPLETED_SQL} THEN transaction_amount ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN transaction_type = 'sell' AND ${COMPLETED_SQL} THEN transaction_amount ELSE 0 END), 0),
       'Bronze', ?
     FROM transactions WHERE phone = ? AND game_room_id = ?
     GROUP BY phone, game_room_id
     ON DUPLICATE KEY UPDATE
       lifetime_transaction_volume = VALUES(lifetime_transaction_volume),
       month_volume = VALUES(month_volume), welcome_volume = VALUES(welcome_volume),
       reward_tier = IF(month_key IN ('', VALUES(month_key)), reward_tier, 'Bronze'), month_key = VALUES(month_key),
       transaction_count = VALUES(transaction_count), last_activity_at = VALUES(last_activity_at),
       buy_total = VALUES(buy_total), send_total = VALUES(send_total),
       receive_total = VALUES(receive_total), sell_total = VALUES(sell_total)`,
    [monthStartWall(month), ...welcomeWindow, month, phone, gameRoomId]
  );

  // With no transactions left (all removed), the totals above have nothing to rebuild from:
  // set them back to zero so an old total does not linger.
  const [[{ left }]] = await conn.query(
    'SELECT COUNT(*) AS `left` FROM transactions WHERE phone = ? AND game_room_id = ?',
    [phone, gameRoomId],
  );
  if (!Number(left)) {
    await conn.query(
      `UPDATE customer_usage SET lifetime_transaction_volume = 0, month_volume = 0, welcome_volume = 0, transaction_count = 0, buy_total = 0,
         send_total = 0, receive_total = 0, sell_total = 0
       WHERE phone = ? AND game_room_id = ?`,
      [phone, gameRoomId],
    );
  }

  const [usageRows] = await conn.query(
    'SELECT GREATEST(month_volume, welcome_volume) AS tier_volume, welcome_volume, reward_tier FROM customer_usage WHERE phone = ? AND game_room_id = ?',
    [phone, gameRoomId]
  );
  if (usageRows[0]) {
    // The first deposit of a new month: the player already starts it with their Welcome Month tier.
    const newMonth = Boolean(before?.month_key) && before.month_key !== month;
    const previousTier = newMonth ? calculateTier(usageRows[0].welcome_volume, tiers) : usageRows[0].reward_tier;
    const nextTier = calculateTier(usageRows[0].tier_volume, tiers);
    await conn.query(
      'UPDATE customer_usage SET reward_tier = ? WHERE phone = ? AND game_room_id = ?',
      [nextTier, phone, gameRoomId]
    );
    // During the Diamond Welcome Month everyone is shown as Diamond, so a change to the
    // earned tier is not news yet: the end-of-month notification tells each player.
    if (!(await isWelcomeMonthActive(conn, gameRoomId))) {
      await createTierChangeNotification({
        connection: conn,
        phone,
        gameRoomId,
        previousTier,
        newTier: nextTier,
      });
    }
  }

  await refreshPlayerCashback(conn, phone, gameRoomId);

  // Daily missions: first take back awards that deposits which no longer count had earned,
  // then credit the 5 AM to 5 AM mission days these transactions fall on.
  const revokedMissions = lostTransactions.length
    ? await revokeTransactionMissions(conn, phone, gameRoomId, lostTransactions)
    : [];
  // A player without an app login cannot hold points: say so instead of failing the upload.
  if (transactionDates.length && !(await hasAppLogin(conn, phone))) {
    return { revokedMissions, missionsSkippedNoLogin: true };
  }
  await creditTransactionMissions(conn, phone, gameRoomId, transactionDates);
  return { revokedMissions, missionsSkippedNoLogin: false };
}

// Imports one game room's transactions: only that room's approved players are matched, so a
// row for another room's player is reported as unmatched and never stored.
async function importTransactions(csv, actor, gameRoomId, { fileName = '' } = {}) {
  if (!Number.isSafeInteger(Number(gameRoomId)) || Number(gameRoomId) < 1) {
    throw new Error('importTransactions needs the game room the file belongs to.');
  }

  if (typeof csv !== 'string' || !csv.trim()) {
    return { success: false, code: 'EMPTY_FILE', message: 'A CSV file is required.' };
  }

  const rows = parseCsv(csv);
  if (rows.length < 2) {
    return { success: false, code: 'INVALID_CSV', message: 'The CSV must include a header and at least one data row.' };
  }

  const headers = rows[0].map(normalizeHeader);
  const requiredHeaders = REQUIRED_HEADERS.map(([header]) => header);
  const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));
  if (missingHeaders.length) {
    const missingHeaderLabels = missingHeaders.map((header) => REQUIRED_HEADERS.find(([name]) => name === header)[1]);
    return {
      success: false,
      code: 'INVALID_HEADERS',
      message: `Missing required column${missingHeaderLabels.length === 1 ? '' : 's'}: ${missingHeaderLabels.join(', ')}.`,
      missingHeaders,
      missingHeaderLabels,
      receivedHeaders: rows[0].map((header) => String(header || '').trim()).filter(Boolean),
      expectedHeaders: REQUIRED_HEADERS.map(([, label]) => label),
    };
  }

  const parsedRows = rows.slice(1).map((values, index) => mapRow(headers, values, index + 2));
  const report = { imported: [], duplicates: [], unmatched: [], invalid: [], fromPayfe: [], beforeSignup: [] };
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();
    const thresholds = await getTierThresholds(conn, gameRoomId);
    // Approved players, with when they signed up (UTC): rewards only count what they did after.
    const [approvedRows] = await conn.query(
      `SELECT phone, DATE_FORMAT(COALESCE(signed_up_at_utc, submitted_at), '%Y-%m-%d %H:%i:%s') AS signed_up_utc
       FROM applications WHERE status = 'approved' AND game_room_id = ?`,
      [gameRoomId],
    );
    const approvedPhones = new Set(approvedRows.map((row) => row.phone));
    // The same moment as US Eastern clock time, like the CSV's own times.
    const signedUpEastern = new Map(approvedRows
      .filter((row) => row.signed_up_utc)
      .map((row) => [row.phone, toEasternWallTime(`${String(row.signed_up_utc).replace(' ', 'T')}Z`)]));
    // When PayFe rewards are on for this room, PayFe provides transactions from the start date
    // (Eastern), so CSV rows from then on are left out and nothing counts twice.
    const [[payfeSetting]] = await conn.query(
      "SELECT DATE_FORMAT(start_date, '%Y-%m-%d 00:00:00') AS payfe_from FROM game_room_payfe_rewards WHERE game_room_id = ? AND enabled = 1",
      [gameRoomId],
    );
    const payfeFrom = payfeSetting?.payfe_from || null;

    for (const row of parsedRows) {
      if (row.error) {
        report.invalid.push({ row: row.rowNumber, reason: row.error });
        continue;
      }

      const normalizedPhone = normalizePhone(row.phone);
      if (!approvedPhones.has(normalizedPhone)) {
        report.unmatched.push({ row: row.rowNumber, transactionId: row.transactionId, phone: row.phone });
        continue;
      }

      const signedUp = signedUpEastern.get(normalizedPhone);
      if (signedUp && row.transactionDate < signedUp) {
        report.beforeSignup.push({ row: row.rowNumber, transactionId: row.transactionId });
        continue;
      }

      if (payfeFrom && row.transactionDate >= payfeFrom) {
        report.fromPayfe.push({ row: row.rowNumber, transactionId: row.transactionId });
        continue;
      }

      const [existing] = await conn.query('SELECT transaction_id FROM transactions WHERE game_room_id = ? AND transaction_id = ? LIMIT 1', [gameRoomId, row.transactionId]);
      if (existing[0]) {
        report.duplicates.push({ row: row.rowNumber, transactionId: row.transactionId });
        continue;
      }

      await conn.query(
        `INSERT INTO transactions
          (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_amount_sats,
           transaction_status, transaction_system, gr_name, game_room_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.transactionId,
          normalizedPhone,
          row.transactionType,
          row.transactionDate,
          row.amount,
          row.amountSats,
          row.status,
          row.transactionSystem,
          row.grName,
          gameRoomId,
        ]
      );
      report.imported.push({ row: row.rowNumber, transactionId: row.transactionId, phone: normalizedPhone, transactionDate: row.transactionDate });
    }

    const importedPhones = [...new Set(report.imported.map((row) => row.phone))];
    let noLoginPlayers = 0;
    for (const phone of importedPhones) {
      const refreshed = await refreshPlayerRewards(conn, phone, gameRoomId, {
        thresholds,
        transactionDates: report.imported.filter((row) => row.phone === phone).map((row) => row.transactionDate),
      });
      if (refreshed?.missionsSkippedNoLogin) noLoginPlayers += 1;
    }

    if (actor) {
      await writeAuditLog(actor, 'transaction_csv_uploaded', 'transaction_dataset', null, {
        ...(fileName ? { fileName } : {}),
        imported: report.imported.length,
        duplicates: report.duplicates.length,
        unmatched: report.unmatched.length,
        invalid: report.invalid.length,
        fromPayfe: report.fromPayfe.length,
        beforeSignup: report.beforeSignup.length,
        noLoginPlayers,
      }, conn);
    }

    await conn.commit();
    return { success: true, ...report, totals: { imported: report.imported.length, duplicates: report.duplicates.length, unmatched: report.unmatched.length, invalid: report.invalid.length, fromPayfe: report.fromPayfe.length, beforeSignup: report.beforeSignup.length, noLoginPlayers } };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length === 10 ? `1${digits}` : digits;
}

module.exports = { importTransactions, parseCsv, refreshPlayerRewards, tierForVolume };