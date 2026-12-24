// Cashback on deposits. Each deposit earns the rate of the player's tier at that moment. It is
// stacked on top of their last 30 days, like tax bands: with Silver from $2,000, a first
// deposit of $2,500 earns the Bronze rate on $2,000 and the Silver rate on $500.
//
// When a deposit is first counted, the rules of that moment (rates, tier amounts, limit, dates
// that count) are locked in with it in cashback_deposits, so new settings only touch new
// deposits. A refund or a late deposit works the player's deposits out again with those rules.
// Payments are separate rows that cover the oldest cashback first, so what is still owed is
// always "earned less paid", and a refund after payment comes off the next cashback.
//
// Cashback never touches points, missions or tiers.
const { addDays, easternDateString } = require('./easternTime');
const { getTierThresholds } = require('./tierService');
const { getWelcomeWindow, recentStartWall, COUNTED_DEPOSIT_SQL } = require('./tierPeriod');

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
async function buildRules(conn, gameRoomId, settings, tierCap = null) {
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
    welcome: welcome ? { from: welcome.window[0], to: welcome.window[1], keptUntil: welcome.keptUntil } : null,
    // A tier set by hand holds the player down, here as on their screen.
    cap: tierCap,
  };
}

// Deposits before the start or during Welcome Month earn nothing.
const countsAt = (at, { from, welcome }) => at >= from && !(welcome && at >= welcome.from && at < welcome.to);

// Pure: the cashback of each deposit. `deposits` are all of one player's counted deposits,
// { id, amount, at, rules }, oldest first; without rules they earn nothing, but like every
// deposit they still build up the 30 days that set the rate.
function workOut(deposits) {
  const results = [];
  const welcomeTotals = new Map();
  const welcomeTotal = ({ from, to }) => {
    const key = `${from}|${to}`;
    if (!welcomeTotals.has(key)) {
      welcomeTotals.set(key, deposits.reduce((sum, deposit) => (deposit.at >= from && deposit.at < to ? sum + cents(deposit.amount) : sum), 0));
    }
    return welcomeTotals.get(key);
  };
  let first = 0; // the oldest deposit still inside the 30 days
  let recent = 0;
  let recentCashback = 0;
  for (const { id, amount, at, rules } of deposits) {
    const start = recentStartWall(at.slice(0, 10));
    for (; deposits[first].at < start; first += 1) {
      recent -= cents(deposits[first].amount);
      recentCashback -= cents(results[first].cashback);
    }
    const before = recent;
    recent += cents(amount);
    const result = { id, cashback: 0, limited: false, parts: [] };
    if (rules && countsAt(at, rules)) {
      const { steps, welcome } = rules;
      const cap = rules.cap ? steps.findIndex((step) => step.tier === rules.cap) : steps.length - 1;
      const amounts = steps.map(() => 0);
      const add = (index, value) => { amounts[Math.min(index, cap)] += value; };
      // The tier Welcome Month earned is a floor while it is kept.
      const floor = welcome && at >= welcome.to && at.slice(0, 10) <= welcome.keptUntil ? welcomeTotal(welcome) : 0;
      const climbFrom = Math.min(Math.max(before, floor), recent);
      if (climbFrom > before) add(steps.findLastIndex((step) => floor >= cents(step.minimum)), climbFrom - before);
      steps.forEach((step, index) => {
        const end = index + 1 < steps.length ? cents(steps[index + 1].minimum) : Infinity;
        add(index, Math.max(0, Math.min(recent, end) - Math.max(climbFrom, cents(step.minimum))));
      });
      result.parts = steps.map((step, index) => ({ tier: step.tier, rate: step.rate, amount: dollars(amounts[index]) })).filter((part) => part.amount > 0);
      // Rates have up to two decimals, so rate x 100 is a whole number.
      const earned = Math.round(steps.reduce((sum, step, index) => sum + amounts[index] * Math.round(step.rate * 100), 0) / 10000);
      const allowed = rules.limit === null ? earned : Math.min(earned, Math.max(0, cents(rules.limit) - recentCashback));
      result.cashback = dollars(allowed);
      result.limited = allowed < earned;
    }
    recentCashback += cents(result.cashback);
    results.push(result);
  }
  return results;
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

// Called whenever a player's transactions changed, inside the caller's database transaction
// and after it locked the player's customer_usage row. New deposits get the rules of now, and
// every deposit is worked out again.
async function refreshPlayerCashback(conn, phone, gameRoomId) {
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
    const [[usage]] = await conn.query('SELECT tier_override FROM customer_usage WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    rulesNow = await buildRules(conn, gameRoomId, settings, usage?.tier_override || null);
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
  const results = workOut(deposits);
  for (const [index, { id, amount, at, rules }] of deposits.entries()) {
    if (!rules) continue;
    const { cashback, limited, parts } = results[index];
    const old = stored.get(id);
    stored.delete(id);
    if (old && cents(old.amount) === cents(cashback) && cents(old.deposit) === cents(amount)
      && Boolean(Number(old.limited)) === limited && JSON.stringify(parseJson(old.parts).map((part) => [part.tier, part.amount])) === JSON.stringify(parts.map((part) => [part.tier, part.amount]))) continue;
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
}

// Each player's deposits that earned cashback, oldest first: Map(phone -> rows).
async function readEarned(conn, gameRoomId, phone = null) {
  const [rows] = await conn.query(
    `SELECT phone, DATE_FORMAT(deposited_at, '%Y-%m-%d') AS day, deposit, amount, limited, parts FROM cashback_deposits
     WHERE game_room_id = ? AND amount > 0${phone ? ' AND phone = ?' : ''} ORDER BY deposited_at, transaction_id`,
    [gameRoomId, ...(phone ? [phone] : [])],
  );
  const players = new Map();
  for (const row of rows) {
    if (!players.has(row.phone)) players.set(row.phone, []);
    players.get(row.phone).push({ day: row.day, deposit: Number(row.deposit), cashback: Number(row.amount), limited: Boolean(Number(row.limited)), parts: parseJson(row.parts) });
  }
  return players;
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
  TIERS, cents, dollars, getSettings, getWelcomeWindow, buildRules, countsAt, workOut, settle,
  refreshPlayerCashback, readEarned, firstEarningDay, readSettings,
};
