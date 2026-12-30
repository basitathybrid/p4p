// Cashback on deposits. Each deposit earns the rate of the tier the player has (see tierPeriod.js).
// The part that takes them into a higher tier earns the higher rate, like tax bands: with Silver from
// $2,000, a first deposit of $2,500 earns the Bronze rate on $2,000 and the Silver rate on $500.
//
// When a deposit is first counted, the rules of that moment (rates, tier amounts, limit, dates
// that count) are locked in with it in cashback_deposits, so new settings only touch new
// deposits. A refund or a late deposit works the player's deposits out again with those rules.
// Cashback goes straight into the player's points: getPointsSummary counts it from these rows.
// Until 2026-12 staff loaded it into the game by hand. Those payments are kept, cover the oldest
// cashback first and never become points, and a refund after one comes off the next cashback.
//
// During a player's own free days a deposit earns at least the rate of the free tier.
//
// Cashback never touches missions or tiers.
const { addDays, easternDateString } = require('./easternTime');
const { getTierThresholds } = require('./tierService');
const { createNotification } = require('./notificationService');
const { isFeatureOn } = require('./roomFeatures');
const { leftSql } = require('./gameRooms');
const { getFreeDays, getPeriodLengths, walkPeriods, COUNTED_DEPOSIT_SQL } = require('./tierPeriod');

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'];
const DEFAULT_RATES = { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 };

const cents = (value) => Math.round(Number(value || 0) * 100);
const dollars = (value) => value / 100;

async function getSettings(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT enabled, bronze_rate, silver_rate, gold_rate, diamond_rate, monthly_limit,
            DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, updated_by
     FROM cashback_settings WHERE game_room_id = ?`,
    [gameRoomId],
  );
  if (!row) return { enabled: false, rates: { ...DEFAULT_RATES }, monthlyLimit: null, startDate: null, updatedBy: null };
  return {
    enabled: Boolean(Number(row.enabled)),
    rates: Object.fromEntries(TIERS.map((tier) => [tier, Number(row[`${tier.toLowerCase()}_rate`])])),
    monthlyLimit: row.monthly_limit === null ? null : Number(row.monthly_limit),
    startDate: row.start_date || null,
    updatedBy: row.updated_by || null,
  };
}

// Everything needed to work out a deposit, in one plain object that can be locked in with it.
async function buildRules(conn, gameRoomId, settings, byHand = null) {
  const thresholds = await getTierThresholds(conn, gameRoomId);
  return {
    steps: TIERS.map((tier, index) => ({
      tier,
      // The first tier starts from the first dollar, whatever its own minimum says.
      minimum: index === 0 ? 0 : Number(thresholds.find((threshold) => threshold.name === tier).minimum),
      rate: settings.rates[tier],
    })),
    limit: settings.monthlyLimit,
    from: `${settings.startDate} 00:00:00`,
    // A tier set by hand holds the player down or lifts them, here as on their screen.
    cap: byHand && !Number(byHand.tier_override_up) ? byHand.tier_override : null,
    floor: byHand && Number(byHand.tier_override_up) ? byHand.tier_override : null,
  };
}

// Pure: the cashback of each deposit. `deposits` are all of one player's counted deposits,
// { id, amount, at, rules }, oldest first; without rules they earn nothing, but like every
// deposit they still count toward their tier. freeDays are the player's own (see tierPeriod.js).
function workOut(deposits, freeDays = [], lengths = []) {
  // A deposit from before cashback counts with the tier amounts of the first one that earned.
  const first = deposits.find(({ rules }) => rules)?.rules;
  if (!first) return deposits.map(({ id }) => ({ id, cashback: 0, limited: false, parts: [] }));
  const { rows } = walkPeriods(deposits, { freeDays, lengths, stepsOf: (deposit) => (deposit.rules || first).steps });
  const given = new Map(); // period -> cashback so far, in cents
  return deposits.map(({ id, amount, at, rules }, index) => {
    const { period, before, held } = rows[index];
    const result = { id, cashback: 0, limited: false, parts: [] };
    if (!rules || at < rules.from) return result;
    const { steps } = rules;
    const placeOf = (tier) => steps.findIndex((step) => step.tier === tier);
    const cap = rules.cap ? placeOf(rules.cap) : steps.length - 1;
    const least = Math.max(held, rules.floor ? placeOf(rules.floor) : 0, ...freeDays.filter((free) => at >= free.from && at < free.to).map((free) => placeOf(free.tier)));
    const total = before + cents(amount);
    const amounts = steps.map(() => 0);
    steps.forEach((step, tier) => {
      const end = tier + 1 < steps.length ? cents(steps[tier + 1].minimum) : Infinity;
      amounts[Math.min(Math.max(tier, least), cap)] += Math.max(0, Math.min(total, end) - Math.max(before, cents(step.minimum)));
    });
    result.parts = steps.map((step, tier) => ({ tier: step.tier, rate: step.rate, amount: dollars(amounts[tier]) })).filter((part) => part.amount > 0);
    // Rates have up to two decimals, so rate x 100 is a whole number.
    const earned = Math.round(steps.reduce((sum, step, tier) => sum + amounts[tier] * Math.round(step.rate * 100), 0) / 10000);
    const allowed = rules.limit === null ? earned : Math.min(earned, Math.max(0, cents(rules.limit) - (given.get(period) || 0)));
    given.set(period, (given.get(period) || 0) + allowed);
    return { ...result, cashback: dollars(allowed), limited: allowed < earned };
  });
}

// Pure: payments cover the oldest cashback first. Returns { due, over, deposits } with what is
// left to pay for each deposit; `over` was paid and later lost to a refund.
function settle(deposits, paid) {
  let left = cents(paid);
  let due = 0;
  const rows = deposits.map((deposit) => {
    const used = Math.min(left, cents(deposit.cashback));
    left -= used;
    due += cents(deposit.cashback) - used;
    return { ...deposit, due: dollars(cents(deposit.cashback) - used) };
  });
  return { due: dollars(due), over: dollars(left), deposits: rows };
}

const parseJson = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

// The player hears about the cashback of their new deposits, once.
async function tellPlayer(conn, phone, gameRoomId, added) {
  const [[state]] = await conn.query(
    `SELECT (SELECT COALESCE(SUM(amount), 0) FROM cashback_deposits WHERE phone = ? AND game_room_id = ? AND deposited_at > ${leftSql('left_at_eastern', 'cashback_deposits.phone', 'cashback_deposits.game_room_id')})
          - (SELECT COALESCE(SUM(amount), 0) FROM cashback_payments p WHERE phone = ? AND game_room_id = ? AND undone_at_utc IS NULL AND p.paid_at_utc > ${leftSql('left_at_utc', 'p.phone', 'p.game_room_id')}) AS due,
       COALESCE((SELECT points_per_dollar FROM game_credit_settings WHERE game_room_id = ?), 1000) AS points_per_dollar`,
    [phone, gameRoomId, phone, gameRoomId, gameRoomId],
  );
  const total = added.reduce((sum, row) => sum + cents(row.cashback), 0);
  // After a refund of cashback that was already loaded, the next cashback makes up for it first.
  if (cents(state.due) < total || !(await isFeatureOn(gameRoomId, 'cashback', conn))) return;
  const points = Math.floor((total * Number(state.points_per_dollar)) / 100);
  if (!points) return;
  await createNotification({
    connection: conn, gameRoomId, recipientRole: 'customer', recipientId: phone, type: 'success',
    title: 'Cashback added to your points',
    message: `You earned $${dollars(total).toFixed(2)} cashback on ${added.length === 1 ? 'your deposit' : `your ${added.length} deposits`}: +${points.toLocaleString('en-US')} ${points === 1 ? 'point' : 'points'}.`,
    eventKey: `cashback:points:${added.at(-1).id}`,
    actionUrl: '/customer/cashback',
  });
}

// Called whenever a player's transactions changed, inside the caller's database transaction
// and after it locked the player's customer_usage row. New deposits get the rules of now, and
// every deposit is worked out again.
async function refreshPlayerCashback(conn, phone, gameRoomId, { tell = true } = {}) {
  const settings = await getSettings(conn, gameRoomId);
  const [storedRows] = await conn.query(
    'SELECT transaction_id, deposit, amount, limited, parts, rules FROM cashback_deposits WHERE game_room_id = ? AND phone = ?',
    [gameRoomId, phone],
  );
  const running = settings.enabled && settings.startDate;
  if (!running && !storedRows.length) return;
  const stored = new Map(storedRows.map((row) => [row.transaction_id, row]));
  let rulesNow = null;
  if (running) {
    const [[usage]] = await conn.query('SELECT tier_override, tier_override_up FROM customer_usage WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    rulesNow = await buildRules(conn, gameRoomId, settings, usage || null);
  }
  const [rows] = await conn.query(
    `SELECT transaction_id AS id, transaction_amount AS amount, DATE_FORMAT(transaction_datetime, '%Y-%m-%d %H:%i:%s') AS at
     FROM transactions WHERE phone = ? AND game_room_id = ? AND ${COUNTED_DEPOSIT_SQL}
     ORDER BY transaction_datetime, transaction_id`,
    [phone, gameRoomId],
  );
  const deposits = rows.map((row) => {
    const old = stored.get(row.id);
    return { ...row, rules: old ? parseJson(old.rules) : rulesNow && row.at >= rulesNow.from ? rulesNow : null };
  });
  const results = workOut(deposits, (await getFreeDays(conn, gameRoomId, [phone])).get(phone), await getPeriodLengths(conn, gameRoomId));
  const added = [];
  for (const [index, { id, amount, at, rules }] of deposits.entries()) {
    if (!rules) continue;
    const { cashback, limited, parts } = results[index];
    const old = stored.get(id);
    stored.delete(id);
    if (old && cents(old.amount) === cents(cashback) && cents(old.deposit) === cents(amount)
      && Boolean(Number(old.limited)) === limited && JSON.stringify(parseJson(old.parts).map((part) => [part.tier, part.amount])) === JSON.stringify(parts.map((part) => [part.tier, part.amount]))) continue;
    if (!old && cashback > 0) added.push({ id, cashback });
    await conn.query(
      `INSERT INTO cashback_deposits (game_room_id, transaction_id, phone, deposited_at, deposit, amount, limited, parts, rules)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE phone = VALUES(phone), deposited_at = VALUES(deposited_at), deposit = VALUES(deposit),
         amount = VALUES(amount), limited = VALUES(limited), parts = VALUES(parts)`,
      [gameRoomId, id, phone, at, amount, cashback, limited ? 1 : 0, JSON.stringify(parts), JSON.stringify(rules)],
    );
  }
  // What is left was refunded or removed. The row keeps its rules, in case it is completed again.
  const gone = [...stored.values()].filter((row) => cents(row.amount) > 0).map((row) => row.transaction_id);
  if (gone.length) {
    await conn.query("UPDATE cashback_deposits SET amount = 0, limited = 0, parts = '[]' WHERE game_room_id = ? AND phone = ? AND transaction_id IN (?)", [gameRoomId, phone, gone]);
  }
  if (tell && added.length) await tellPlayer(conn, phone, gameRoomId, added);
}

// One player's cashback as points, a row for each deposit: takes [phone, gameRoomId]. The part staff
// loaded by hand, the oldest first, is left out, as in settle().
const CASHBACK_POINTS_SQL = `SELECT * FROM (
  SELECT transaction_id, deposited_at, created_at, deposit, FLOOR(LEAST(amount, running - paid) * rate) AS points FROM (
    SELECT d.transaction_id, d.deposited_at, d.created_at, d.deposit, d.amount,
      SUM(d.amount) OVER (ORDER BY d.deposited_at, d.transaction_id) AS running,
      (SELECT COALESCE(SUM(p.amount), 0) FROM cashback_payments p WHERE p.phone = d.phone AND p.game_room_id = d.game_room_id AND p.undone_at_utc IS NULL AND p.paid_at_utc > ${leftSql('left_at_utc', 'p.phone', 'p.game_room_id')}) AS paid,
      COALESCE((SELECT s.points_per_dollar FROM game_credit_settings s WHERE s.game_room_id = d.game_room_id), 1000) AS rate
    FROM cashback_deposits d WHERE d.phone = ? AND d.game_room_id = ? AND d.deposited_at > ${leftSql('left_at_eastern', 'd.phone', 'd.game_room_id')}
  ) counted
) cashback_points WHERE points > 0`;

// Each player's deposits that earned cashback, oldest first: Map(phone -> rows).
async function readEarned(conn, gameRoomId, phone = null) {
  const [rows] = await conn.query(
    `SELECT phone, DATE_FORMAT(deposited_at, '%Y-%m-%d %H:%i:%s') AS at, deposit, amount, limited, parts FROM cashback_deposits
     WHERE game_room_id = ? AND amount > 0 AND deposited_at > ${leftSql('left_at_eastern', 'cashback_deposits.phone', 'cashback_deposits.game_room_id')}${phone ? ' AND phone = ?' : ''} ORDER BY deposited_at, transaction_id`,
    [gameRoomId, ...(phone ? [phone] : [])],
  );
  const players = new Map();
  for (const row of rows) {
    if (!players.has(row.phone)) players.set(row.phone, []);
    players.get(row.phone).push({ day: row.at.slice(0, 10), at: row.at, deposit: Number(row.deposit), cashback: Number(row.amount), limited: Boolean(Number(row.limited)), parts: parseJson(row.parts) });
  }
  return players;
}

// Pure: the settings from a form, or what is wrong with them. Once cashback is running its
// start date stays as it is.
function readSettings(body, current, today = easternDateString()) {
  if (typeof body?.enabled !== 'boolean') return { error: 'Choose whether cashback is on or off.' };
  const rates = {};
  for (const tier of TIERS) {
    const rate = body.rates?.[tier];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 20 || Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-6) {
      return { error: `The ${tier} rate must be from 0 to 20, with at most two decimals.` };
    }
    rates[tier] = Math.round(rate * 100) / 100;
  }
  const limit = body.monthlyLimit ?? null;
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000000)) {
    return { error: 'The limit must be a whole number from 1 to 1,000,000, or empty for no limit.' };
  }
  const settings = { enabled: body.enabled, rates, monthlyLimit: limit, startDate: null };
  if (!body.enabled) return { settings };
  if (current.enabled && current.startDate && current.startDate <= today) return { settings: { ...settings, startDate: current.startDate } };
  const start = String(body.startDate || '');
  const date = new Date(`${start}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== start) {
    return { error: 'Choose the day cashback starts.' };
  }
  if (start < today || start > addDays(today, 92)) return { error: 'Cashback can start today or up to 92 days from now.' };
  return { settings: { ...settings, startDate: start } };
}

module.exports = {
  TIERS, cents, dollars, getSettings, buildRules, workOut, settle,
  refreshPlayerCashback, readEarned, readSettings, CASHBACK_POINTS_SQL,
};
