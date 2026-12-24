// Monthly cashback on deposits. A month's deposits fill the tiers from the bottom up, and each
// part earns the rate of the tier it falls in, like tax bands: with Silver from $2,000,
// $2,500 earns the Bronze rate on $2,000 and the Silver rate on $500.
//
// The month in progress is always worked out live. When a month ends its rules (rates, tier
// amounts, limit, dates that count) are locked in cashback_closed_months, and every player's
// cashback is kept in cashback_months. A later refund or late deposit works that player's
// months out again with the locked rules. Payments are separate rows, so what is still owed is
// always "earned less paid", and a refund after payment comes off another month.
//
// Cashback never touches points, missions or tiers.
const { addDays, toEasternWallTime, easternDateString } = require('./easternTime');
const { getTierThresholds, tierForVolume } = require('./tierService');
const { monthKey, addMonths, monthStartWall, COUNTED_DEPOSIT_SQL } = require('./tierMonth');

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

// The last Diamond Welcome Month of a room, as Eastern clock times. Deposits made during it
// earn no cashback. { active, endsOn, window: [from, to] } or null.
async function getWelcomeWindow(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT DATE_FORMAT(started_at, '%Y-%m-%dT%H:%i:%sZ') AS started, DATE_FORMAT(COALESCE(ended_at, ends_at), '%Y-%m-%dT%H:%i:%sZ') AS ended,
            DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on, (enabled = 1 AND ends_at > UTC_TIMESTAMP()) AS active
     FROM tier_welcome_month WHERE game_room_id = ? AND started_at IS NOT NULL`,
    [gameRoomId],
  );
  if (!row?.started || !row.ended) return null;
  // The timed check notes the end a few minutes late; the month really ends at midnight.
  const midnight = `${addDays(row.ends_on, 1)} 00:00:00`;
  const ended = toEasternWallTime(row.ended);
  return { active: Boolean(Number(row.active)), endsOn: row.ends_on, window: [toEasternWallTime(row.started), ended < midnight ? ended : midnight] };
}

// Everything needed to work out a month, in one plain object that can be locked in.
async function buildRules(conn, gameRoomId, settings) {
  const [thresholds, welcome] = [await getTierThresholds(conn, gameRoomId), await getWelcomeWindow(conn, gameRoomId)];
  return {
    steps: TIERS.map((tier, index) => ({
      tier,
      // The first tier starts from the first dollar, whatever its own minimum says.
      minimum: index === 0 ? 0 : Number(thresholds.find((threshold) => threshold.name === tier).minimum),
      rate: settings.rates[tier],
    })),
    limit: settings.monthlyLimit,
    from: `${settings.startDate} 00:00:00`,
    skip: welcome ? welcome.window : null,
  };
}

const countsAt = (at, rules) => at >= rules.from && !(rules.skip && at >= rules.skip[0] && at < rules.skip[1]);

// Pure: one player's month. `deposits` are { amount, at }, oldest first, all from that month.
// Deposits that earn nothing (before the start, or during Welcome Month) still fill the tiers,
// so the rate always matches the tier the player is shown.
function workOut(deposits, rules) {
  const parts = rules.steps.map((step, index) => ({
    ...step, start: cents(step.minimum), end: index + 1 < rules.steps.length ? cents(rules.steps[index + 1].minimum) : Infinity, amount: 0,
  }));
  let running = 0;
  for (const deposit of deposits) {
    const next = running + cents(deposit.amount);
    if (countsAt(deposit.at, rules)) {
      for (const part of parts) part.amount += Math.max(0, Math.min(next, part.end) - Math.max(running, part.start));
    }
    running = next;
  }
  // Rates have up to two decimals, so rate x 100 is a whole number.
  for (const part of parts) part.cashback = Math.round((part.amount * Math.round(part.rate * 100)) / 10000);
  const earned = parts.reduce((sum, part) => sum + part.cashback, 0);
  const amount = rules.limit === null || rules.limit === undefined ? earned : Math.min(earned, cents(rules.limit));
  return {
    deposits: dollars(running),
    counted: dollars(parts.reduce((sum, part) => sum + part.amount, 0)),
    parts: parts.map((part) => ({ tier: part.tier, rate: part.rate, minimum: part.minimum, amount: dollars(part.amount), cashback: dollars(part.cashback) })),
    earned: dollars(earned),
    amount: dollars(amount),
    limited: amount < earned,
  };
}

const tierOf = (deposits, rules) => tierForVolume(deposits, rules.steps.map((step) => ({ name: step.tier, minimum: step.minimum })));

// Pure: what one player is still owed for each month. Money paid for a month covers that month
// first; anything over (its cashback went down after a refund) covers other months, oldest first.
// Returns { byMonth: Map(month -> { paid, due }), over } with `over` not covered by any month yet.
function settle(months, payments) {
  const byMonth = new Map([...months].sort((a, b) => a.month.localeCompare(b.month)).map(({ month, amount }) => [month, { left: cents(amount), paid: 0 }]));
  let over = 0;
  const paidFor = new Map();
  for (const payment of payments) paidFor.set(payment.month, (paidFor.get(payment.month) || 0) + cents(payment.amount));
  const cover = (entry, amount) => {
    const used = Math.min(entry.left, amount);
    entry.left -= used;
    entry.paid += used;
    return amount - used;
  };
  for (const [month, amount] of paidFor) over += byMonth.has(month) ? cover(byMonth.get(month), amount) : amount;
  for (const entry of byMonth.values()) over = cover(entry, over);
  return {
    byMonth: new Map([...byMonth].map(([month, { left, paid }]) => [month, { paid: dollars(paid), due: dollars(left) }])),
    over: dollars(over),
  };
}

// The deposits that count, oldest first: Map(phone -> Map(month -> [{ amount, at }])).
async function readDeposits(conn, gameRoomId, { fromMonth, toMonth, phone = null }) {
  const [rows] = await conn.query(
    `SELECT phone, transaction_amount AS amount, DATE_FORMAT(transaction_datetime, '%Y-%m-%d %H:%i:%s') AS paid_at
     FROM transactions
     WHERE game_room_id = ? AND transaction_datetime >= ? AND transaction_datetime < ? AND ${COUNTED_DEPOSIT_SQL}${phone ? ' AND phone = ?' : ''}
     ORDER BY transaction_datetime, transaction_id`,
    [gameRoomId, monthStartWall(fromMonth), monthStartWall(addMonths(toMonth, 1)), ...(phone ? [phone] : [])],
  );
  const players = new Map();
  for (const row of rows) {
    if (!players.has(row.phone)) players.set(row.phone, new Map());
    const months = players.get(row.phone);
    const month = row.paid_at.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push({ amount: row.amount, at: row.paid_at });
  }
  return players;
}

const parseRules = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

// Locks in every month that has ended since cashback started, and works out what each player
// earned. Returns the months closed now, as { month, players, amount }.
async function closeMonths(conn, gameRoomId, { now = new Date() } = {}) {
  const settings = await getSettings(conn, gameRoomId);
  const closed = [];
  if (!settings.enabled || !settings.startDate) return closed;
  const current = monthKey(now);
  for (let month = settings.startDate.slice(0, 7); month < current; month = addMonths(month, 1)) {
    const [[done]] = await conn.query('SELECT month FROM cashback_closed_months WHERE game_room_id = ? AND month = ?', [gameRoomId, month]);
    if (done) continue;
    const rules = await buildRules(conn, gameRoomId, settings);
    await conn.beginTransaction();
    try {
      // First thing in the transaction: it waits for any player being updated right now (see
      // refreshPlayerCashback), so the deposits read below include theirs.
      const [added] = await conn.query('INSERT IGNORE INTO cashback_closed_months (game_room_id, month, rules) VALUES (?, ?, ?)', [gameRoomId, month, JSON.stringify(rules)]);
      if (added.affectedRows) {
        const rows = [];
        for (const [phone, months] of await readDeposits(conn, gameRoomId, { fromMonth: month, toMonth: month })) {
          const result = workOut(months.get(month) || [], rules);
          if (result.amount > 0) rows.push([gameRoomId, phone, month, result.deposits, result.amount]);
        }
        if (rows.length) await conn.query('INSERT INTO cashback_months (game_room_id, phone, month, deposits, amount) VALUES ?', [rows]);
        closed.push({ month, players: rows.length, amount: dollars(rows.reduce((sum, row) => sum + cents(row[4]), 0)) });
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    }
  }
  return closed;
}

// Called whenever a player's transactions changed: their finished months are worked out again
// with the rules locked in at the time. Runs inside the caller's database transaction.
async function refreshPlayerCashback(conn, phone, gameRoomId) {
  // A locking read sees a month closed a moment ago, and makes one being closed wait for us.
  const [closed] = await conn.query('SELECT month, rules FROM cashback_closed_months WHERE game_room_id = ? ORDER BY month LOCK IN SHARE MODE', [gameRoomId]);
  if (!closed.length) return;
  const months = (await readDeposits(conn, gameRoomId, { fromMonth: closed[0].month, toMonth: closed[closed.length - 1].month, phone })).get(phone) || new Map();
  for (const { month, rules } of closed) {
    const result = workOut(months.get(month) || [], parseRules(rules));
    if (result.amount > 0) {
      await conn.query(
        `INSERT INTO cashback_months (game_room_id, phone, month, deposits, amount) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE deposits = VALUES(deposits), amount = VALUES(amount)`,
        [gameRoomId, phone, month, result.deposits, result.amount],
      );
    } else {
      await conn.query('DELETE FROM cashback_months WHERE game_room_id = ? AND phone = ? AND month = ?', [gameRoomId, phone, month]);
    }
  }
}

// The first day that earns cashback: the start date, or the day after a Welcome Month that is
// still running then.
function firstEarningDay(settings, welcome) {
  if (!settings.startDate) return null;
  const after = welcome?.active ? addDays(welcome.endsOn, 1) : null;
  return after && after > settings.startDate ? after : settings.startDate;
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
    return { error: 'The monthly limit must be a whole number from 1 to 1,000,000, or empty for no limit.' };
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
  TIERS, cents, getSettings, getWelcomeWindow, buildRules, countsAt, workOut, tierOf, settle, readDeposits, parseRules,
  closeMonths, refreshPlayerCashback, firstEarningDay, readSettings,
};
