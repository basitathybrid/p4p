const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { notifySupervisors } = require('./notificationService');
const { easternDateString, addDays, toEasternWallTime } = require('./easternTime');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { isFeatureOn } = require('./roomFeatures');
const { startTierDay, recountPlayers, getPeriodDays } = require('./tierPeriod');

// The free tier: a master account switches on Silver, Gold or Diamond for a number of days, and every
// player gets their own days of it (free_tier_players). Players who are in the room get them from its
// first day, a new player from the day they are approved, as long as that is not after ends_on. So
// nobody gets fewer days for joining late. It only ever lifts a player, and a tier set by hand wins.
//
// Diamond for a month or more is the Diamond Welcome Month, and does one thing more: it is a period
// of its own (see tierPeriod.js). It starts the player from $0, and what they deposit in it decides
// their tier for the 30 days after it.
//
// Each game room has its own settings row (tier_welcome_month, keyed by game_room_id). Rows store
// moments in UTC; the days run to midnight Eastern. It starts at once, or on a later day: the
// planned_ columns hold that plan, and a timed check starts it at midnight Eastern. Until then
// players and the sign-up page see a countdown; tiers and rewards stay as they are.

const REMINDER_DAYS = 3;
const DAY_MS = 86400000;
const MAX_LENGTH_DAYS = 92;
const MAX_PLAN_DAYS = 365;
const PLAN_CHECK_SECONDS = 15;
const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'];
const FREE_TIERS = TIERS.slice(1);
const MONTH_DAYS = 28; // from this length it is a month

// Tiers are an ENUM from Bronze to Diamond, so + 0 gives their order, from 1.
const rank = (tier) => TIERS.indexOf(tier) + 1;
const lastDayOf = (startsOn, days) => addDays(startsOn, days - 1);
// Only the Diamond Welcome Month starts everyone's deposits from $0: a few days must not.
const restartsFor = (tier, days) => tier === 'Diamond' && days >= MONTH_DAYS;

// What it is called: "Diamond Welcome Month", "Silver Month", "Gold Days"...
function nameOf(tier, days, restarts = restartsFor(tier, days)) {
  if (restarts) return 'Diamond Welcome Month';
  return `${tier} ${days <= 1 ? 'Day' : days < MONTH_DAYS ? 'Days' : days <= 32 ? 'Month' : 'Months'}`;
}
const say = (name, one, many) => `${name} ${/s$/.test(name) ? many : one}`;

// The order of the free tier a player has right now, 1 for none. Used inside SQL everywhere a
// player's tier is shown, so every screen agrees and it ends on time by itself. `table` is the
// customer_usage table or its alias.
const freeRankSql = (table) => `COALESCE((SELECT MAX(free.tier + 0) FROM free_tier_players free
  WHERE free.game_room_id = ${table}.game_room_id AND free.phone = ${table}.phone AND free.ends_at > UTC_TIMESTAMP()), 1)`;

const columnsOf = (alias) => (name) => (alias ? `${alias}.${name}` : name);
// A tier set by hand goes one of two ways (tier_override_up). Down: it holds the player down, never up;
// when their period is over and they earn less, it waits until they earn more again. Up: they have at
// least that tier, and still move higher when their deposits or a free tier give more.
const setBy = (alias, up) => `CASE WHEN ${columnsOf(alias)('tier_override_up')} = ${up ? 1 : 0} THEN ${columnsOf(alias)('tier_override')} + 0 END`;
const depositRankSql = (alias) => `COALESCE(${columnsOf(alias)('reward_tier')} + 0, 1)`;
const earnedRankSql = (alias) => `GREATEST(${depositRankSql(alias)}, COALESCE(${setBy(alias, true)}, 1))`;
const liftedRankSql = (alias) => `GREATEST(${earnedRankSql(alias)}, ${freeRankSql(alias || 'customer_usage')})`;

const heldSql = (alias, rankSql) => `ELT(LEAST(COALESCE(${setBy(alias, false)}, ${TIERS.length}), ${rankSql}), ${TIERS.map((tier) => `'${tier}'`).join(', ')})`;

// True when a hand-set tier decides what the player is shown right now.
const overrideAppliesSql = (alias = 'u') => `(COALESCE(${setBy(alias, false)} <= ${liftedRankSql(alias)}, FALSE)
  OR COALESCE(${setBy(alias, true)} > GREATEST(${depositRankSql(alias)}, ${freeRankSql(alias || 'customer_usage')}), FALSE))`;

// True when a player's own tier (their free days aside) is one the game room gave them.
const givenSql = (alias = 'u') => `COALESCE(${setBy(alias, true)} > ${depositRankSql(alias)}, FALSE)`;
const HELD_DOWN_SQL = '(u.tier_override IS NOT NULL AND u.tier_override_up = 0)';

// The tier a player is shown: the higher of what their volume earned and the free tier
// they have, held down or lifted by a hand-set tier. `alias` is the customer_usage table
// alias ('' when the table is not aliased).
const shownTierSql = (alias = 'u') => heldSql(alias, liftedRankSql(alias));

// The tier a player has earned (or been given by hand), ignoring the free tier.
const earnedTierSql = (alias = 'u') => heldSql(alias, earnedRankSql(alias));

const pad = (value) => String(value).padStart(2, '0');

function isDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// The UTC moment Eastern midnight starts on `dateString`.
function easternMidnightUtc(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  for (const offsetHours of [5, 4]) {
    const candidate = new Date(Date.UTC(year, month - 1, day, offsetHours, 0, 0));
    const wall = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    }).formatToParts(candidate).reduce((parts, part) => ({ ...parts, [part.type]: part.value }), {});
    if (`${wall.year}-${wall.month}-${wall.day}` === dateString && Number(wall.hour) % 24 === 0) return candidate;
  }
  return new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
}

function utcSql(date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} `
    + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function fromUtcSql(value) {
  return value ? new Date(`${String(value).replace(' ', 'T')}Z`) : null;
}

function dateLabel(dateString) {
  return new Date(`${dateString}T12:00:00.000Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

async function readSettings(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT enabled, tier, restarts, days, planned_tier AS plannedTier, planned_days AS plannedDays, DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn,
            DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS startedAt,
            DATE_FORMAT(ends_at, '%Y-%m-%d %H:%i:%s') AS endsAt,
            DATE_FORMAT(planned_starts_on, '%Y-%m-%d') AS plannedStartsOn,
            DATE_FORMAT(planned_ends_on, '%Y-%m-%d') AS plannedEndsOn, planned_by AS plannedBy,
            started_by AS startedBy, (enabled = 1 AND ends_at > UTC_TIMESTAMP()) AS active
     FROM tier_welcome_month WHERE game_room_id = ?`,
    [gameRoomId],
  );
  if (!row) return { enabled: false, active: false, endsOn: null, endsAt: null, startedAt: null, startedBy: null, daysLeft: 0, planned: null };
  const endsAt = fromUtcSql(row.endsAt);
  const active = Boolean(Number(row.active));
  const restarts = Boolean(Number(row.restarts));
  return {
    enabled: Boolean(Number(row.enabled)),
    active,
    tier: row.tier,
    restarts,
    days: row.days,
    name: nameOf(row.tier, row.days, restarts),
    endsOn: row.endsOn,
    endsOnLabel: row.endsOn ? dateLabel(row.endsOn) : null,
    endsAt: endsAt ? endsAt.toISOString() : null,
    startedAt: row.startedAt ? fromUtcSql(row.startedAt).toISOString() : null,
    startedBy: row.startedBy,
    daysLeft: active && endsAt ? Math.max(1, Math.ceil((endsAt.getTime() - Date.now()) / 86400000)) : 0,
    planned: !active && row.plannedStartsOn ? {
      tier: row.plannedTier,
      days: row.plannedDays,
      restarts: restartsFor(row.plannedTier, row.plannedDays),
      name: nameOf(row.plannedTier, row.plannedDays),
      startsOn: row.plannedStartsOn,
      startsOnLabel: dateLabel(row.plannedStartsOn),
      endsOn: row.plannedEndsOn,
      endsOnLabel: dateLabel(row.plannedEndsOn),
      by: row.plannedBy,
    } : null,
  };
}

// The free tier a player has now, or null.
async function freeTierNow(conn, gameRoomId, phone) {
  const [[row]] = await conn.query('SELECT MAX(tier + 0) AS place FROM free_tier_players WHERE game_room_id = ? AND phone = ? AND ends_at > UTC_TIMESTAMP()', [gameRoomId, phone]);
  return TIERS[Number(row?.place || 0) - 1] || null;
}

// What a player who earned `tier` is shown with a tier set by hand, in either direction, and `free`.
function seenTier(tier, free, override = null, up = false) {
  const lifted = liftedTier(liftedTier(tier, free), up ? override : null);
  return override && !up && rank(override) < rank(lifted) ? override : lifted;
}

// What a player who earned `tier` is shown while `free` is on.
const liftedTier = (tier, free) => (rank(free) > rank(tier) ? free : tier);

// The countdown to a planned month: when it starts and ends, and what deposits will earn then.
// Null when no month is planned.
async function plannedMonth(gameRoomId, conn = db) {
  const { planned } = await readSettings(conn, gameRoomId);
  if (!planned) return null;
  return {
    tier: planned.tier,
    name: planned.name,
    startsOn: planned.startsOn,
    // The last day of a player who is in the room when it starts.
    endsOn: lastDayOf(planned.startsOn, planned.days),
    days: planned.days,
    startsAt: easternMidnightUtc(planned.startsOn).toISOString(),
    offers: await welcomeOffers(conn, gameRoomId, planned.tier, planned.startsOn),
  };
}

// What a customer's screens need in the room they are signed in to: whether they have free days now,
// when their own end, and their earned tier. tierUntil is the last day the tier they earn in the
// Diamond Welcome Month is kept.
async function customerWelcomeStatus(phone, gameRoomId, conn = db) {
  if (!gameRoomId) return { active: false };
  const [[usage]] = await conn.query(
    `SELECT ${earnedTierSql('')} AS earnedTier, CASE WHEN tier_override_up = 0 THEN tier_override END AS held FROM customer_usage WHERE phone = ? AND game_room_id = ?`,
    [phone, gameRoomId],
  );
  const [[free]] = await conn.query(
    `SELECT tier, restarts, days, DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn, DATE_FORMAT(starts_at, '%Y-%m-%d %H:%i:%s') AS startedAt, DATE_FORMAT(ends_at, '%Y-%m-%d %H:%i:%s') AS endsAt
     FROM free_tier_players WHERE phone = ? AND game_room_id = ? AND ends_at > UTC_TIMESTAMP() ORDER BY tier DESC, ends_at DESC LIMIT 1`,
    [phone, gameRoomId],
  );
  const restarts = Boolean(Number(free?.restarts));
  // It changes nothing for a player whose own tier is as high.
  if (free && (restarts || rank(usage?.earnedTier) < rank(free.tier))) {
    const endsAt = fromUtcSql(free.endsAt);
    return {
      active: true,
      tier: free.tier,
      name: nameOf(free.tier, free.days, restarts),
      restarts,
      endsOn: free.endsOn,
      endsOnLabel: dateLabel(free.endsOn),
      endsAt: endsAt.toISOString(),
      startedAt: fromUtcSql(free.startedAt).toISOString(),
      daysLeft: Math.max(1, Math.ceil((endsAt.getTime() - Date.now()) / DAY_MS)),
      earnedTier: usage?.earnedTier || 'Bronze',
      tierUntil: restarts ? addDays(free.endsOn, await getPeriodDays(conn, gameRoomId)) : null,
    };
  }
  const { planned } = await readSettings(conn, gameRoomId);
  // A tier that holds a player down still wins then, so that player gets no countdown. Nor does one whose own
  // tier is already as high.
  if (!planned || usage?.held || (!planned.restarts && rank(usage?.earnedTier) >= rank(planned.tier))) return { active: false };
  return { active: false, planned: await plannedMonth(gameRoomId, conn) };
}

// Gives the approved players of a room who have not had it yet their own days of the free tier that
// is on. `atStart` is its first day: then they run from the moment it started. Later (or for one
// `phone`) they are new players, whose days run from today. Deposits they made while they waited for
// approval count too. Safe to run as often as you like: each player gets it once.
async function giveFreeDays(conn, gameRoomId, { phone = null, atStart = false, now = new Date() } = {}) {
  const [[program]] = await conn.query(
    `SELECT tier, restarts, days, DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS startedAt FROM tier_welcome_month
     WHERE game_room_id = ? AND enabled = 1 AND ends_at > ?`,
    [gameRoomId, utcSql(now)],
  );
  if (!program) return 0;
  const [players] = await conn.query(
    `SELECT a.phone, DATE_FORMAT(COALESCE(a.signed_up_at_utc, a.submitted_at), '%Y-%m-%d %H:%i:%s') AS signedUp FROM applications a
     WHERE a.game_room_id = ? AND a.status = 'approved'${phone ? ' AND a.phone = ?' : ''}
       AND NOT EXISTS (SELECT 1 FROM free_tier_players f WHERE f.game_room_id = a.game_room_id AND f.phone = a.phone AND f.program_started_at = ?)`,
    [gameRoomId, ...(phone ? [phone] : []), program.startedAt],
  );
  if (!players.length) return 0;
  const started = fromUtcSql(program.startedAt);
  const lastDay = lastDayOf(easternDateString(atStart ? started : now), program.days);
  const endsAt = easternMidnightUtc(addDays(lastDay, 1));
  const rows = players.map((player) => {
    const from = atStart || player.signedUp < program.startedAt ? started : fromUtcSql(player.signedUp);
    return [
      gameRoomId, player.phone, program.startedAt, program.tier, program.restarts, program.days,
      toEasternWallTime(from.toISOString()), `${addDays(lastDay, 1)} 00:00:00`, lastDay, utcSql(atStart ? started : now), utcSql(endsAt),
      // Too short for a "3 days left" reminder: it counts as sent.
      program.days <= REMINDER_DAYS + 1 ? utcSql(now) : null,
    ];
  });
  await conn.query(
    `INSERT IGNORE INTO free_tier_players
       (game_room_id, phone, program_started_at, tier, restarts, days, from_eastern, to_eastern, ends_on, starts_at, ends_at, reminded_at) VALUES ?`,
    [rows],
  );
  // Everyone needs a row to be shown their tier, also without a deposit.
  await conn.query('INSERT IGNORE INTO customer_usage (phone, game_room_id) VALUES ?', [players.map((player) => [player.phone, gameRoomId])]);
  const phones = players.map((player) => player.phone);
  const restarts = Boolean(Number(program.restarts));
  if (restarts) await recountPlayers(conn, gameRoomId, { phones, now });
  // The players of the first day hear it from startMonth.
  if (!atStart) {
    await welcomePlayers(conn, gameRoomId, {
      tier: program.tier, restarts, phones, keyPrefix: `tier-welcome:own:${program.startedAt}:`,
      text: `You are ${program.tier} for free until ${dateLabel(lastDay)}, your own ${nameOf(program.tier, program.days, restarts)}`,
    });
  }
  return players.length;
}

// Sends one notification to every approved player of one game room. `messageSql` may use
// u (customer_usage); `whereSql` narrows it to some players and may also use a (applications).
async function notifyAllPlayers(conn, {
  gameRoomId, title, messageSql, params = [], keyPrefix, type = 'info', whereSql = 'TRUE', whereParams = [], actionUrl = '/customer/tiers', actionLabel = 'View my tier',
}) {
  await conn.query(
    `INSERT INTO notifications
       (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
     SELECT 'customer', a.phone, ?, ${messageSql}, ?, LEFT(CONCAT(?, a.phone), 128), ?, ?, a.game_room_id
     FROM applications a
     LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     WHERE a.status = 'approved' AND a.game_room_id = ? AND (${whereSql})
     ON DUPLICATE KEY UPDATE id = id`,
    [title, ...params, type, keyPrefix, actionUrl, JSON.stringify({ kind: 'tier_welcome', actionLabel }), gameRoomId, ...whereParams],
  );
}

// What a deposit earns during the month: only what is running in the room on `onDate`. Empty when
// nothing is.
async function welcomeOffers(conn, gameRoomId, tier, onDate = easternDateString()) {
  // Loaded here, not at the top: cashbackService.js uses this file too.
  const cashback = await require('./cashbackService').getSettings(conn, gameRoomId);
  const offers = [];
  if (cashback.enabled && cashback.startDate <= onDate && cashback.rates[tier] > 0 && await isFeatureOn(gameRoomId, 'cashback', conn)) {
    offers.push(`${cashback.rates[tier]}% cashback on every deposit`);
  }
  return offers;
}

// A free tier that only lifts players is news only for those it lifts.
const liftedOnly = ({ tier, restarts }) => (restarts ? 'TRUE' : `${earnedRankSql('u')} < ${rank(tier)}`);

// Tells players that their own free days are over. `whereSql` picks the rows (alias f), which all
// belong to one kind of free tier.
async function sendEndNotifications(conn, gameRoomId, { tier, restarts, days }, whereSql, params, stamp) {
  const name = nameOf(tier, days, restarts);
  const mine = `EXISTS (SELECT 1 FROM free_tier_players f WHERE f.game_room_id = a.game_room_id AND f.phone = a.phone AND ${whereSql})`;
  if (!restarts) {
    await notifyAllPlayers(conn, {
      gameRoomId,
      title: say(name, 'has ended', 'have ended'),
      messageSql: `CONCAT('You are now ', ${earnedTierSql()}, IF(${givenSql()}, ', set by your game room.', ', the tier your deposits earned.'), ' New deposits can move you up.')`,
      whereSql: `${liftedOnly({ tier, restarts })} AND ${mine}`,
      whereParams: params,
      keyPrefix: `tier-welcome:end:${stamp}:`,
    });
    return;
  }
  const until = `(SELECT DATE_FORMAT(DATE_ADD(MAX(f.ends_on), INTERVAL ${Number(await getPeriodDays(conn, gameRoomId))} DAY), '%b %e, %Y') FROM free_tier_players f WHERE f.game_room_id = a.game_room_id AND f.phone = a.phone AND f.restarts = 1)`;
  await notifyAllPlayers(conn, {
    gameRoomId,
    title: 'Your Diamond Welcome Month has ended',
    messageSql: `CASE IF(${givenSql()}, 'given', ${earnedTierSql()})
      WHEN 'given' THEN CONCAT('You are now ', ${earnedTierSql()}, ', set by your game room. New deposits still count.')
      WHEN 'Diamond' THEN CONCAT('Your deposits earned Diamond, so you stay Diamond until ', ${until}, '. Well played!')
      WHEN 'Bronze' THEN 'You are now Bronze. Every deposit moves you up.'
      ELSE CONCAT('You are now ', ${earnedTierSql()}, ', the tier your deposits earned. You keep it until ', ${until}, ', and new deposits can move you up.') END`,
    whereSql: mine,
    whereParams: params,
    keyPrefix: `tier-welcome:end:${stamp}:`,
  });
}

// Runs every few minutes: new players get their days, each player hears it when 3 days are left and
// when theirs are over, and a free tier closes for new players after its last day.
async function runWelcomeMonthJobs() {
  // The new day comes before the messages, so they give the right tiers. One that fails is tried
  // again next time, and does not hold up the others.
  for (const job of [giveNewPlayers, startTierDay, remindPlayers, tellEnded, closePrograms]) {
    try {
      await job();
    } catch (error) {
      console.error('free tier job failed:', job.name, error);
    }
  }
}

async function giveNewPlayers() {
  const [open] = await db.query('SELECT game_room_id AS id FROM tier_welcome_month WHERE enabled = 1 AND ends_at > UTC_TIMESTAMP()');
  for (const room of open) await inTransaction((conn) => giveFreeDays(conn, room.id));
}

async function inTransaction(work) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// Players whose days are alike, so one message fits them all.
const ALIKE = "game_room_id AS room, tier, restarts, days, DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn, DATE_FORMAT(program_started_at, '%Y-%m-%d %H:%i:%s') AS program";
const alikeParams = (group) => [group.program, group.tier, group.days, group.endsOn];
const ALIKE_SQL = 'f.program_started_at = ? AND f.tier = ? AND f.days = ? AND f.ends_on = ?';

async function remindPlayers() {
  const soon = `f.reminded_at IS NULL AND f.ends_at > UTC_TIMESTAMP() AND f.ends_at <= UTC_TIMESTAMP() + INTERVAL ${REMINDER_DAYS} DAY`;
  const [groups] = await db.query(`SELECT DISTINCT ${ALIKE} FROM free_tier_players f WHERE ${soon}`);
  for (const group of groups) {
    const restarts = Boolean(Number(group.restarts));
    await inTransaction(async (conn) => {
      await notifyAllPlayers(conn, {
        gameRoomId: group.room,
        title: `${REMINDER_DAYS} days left of ${group.tier}`,
        messageSql: `CASE WHEN ${earnedTierSql()} = 'Diamond' AND NOT ${givenSql()}
            THEN CONCAT(?, '. You earned Diamond, so you stay Diamond.')
            ELSE CONCAT(?, '. You will then move to ', ${earnedTierSql()}, '. Deposits until then can earn you a higher tier.') END`,
        params: Array(2).fill(`Your ${say(nameOf(group.tier, group.days, restarts), 'ends', 'end')} on ${dateLabel(group.endsOn)}`),
        whereSql: `${liftedOnly({ tier: group.tier, restarts })} AND EXISTS (SELECT 1 FROM free_tier_players f WHERE f.game_room_id = a.game_room_id AND f.phone = a.phone AND ${ALIKE_SQL} AND ${soon})`,
        whereParams: alikeParams(group),
        keyPrefix: `tier-welcome:reminder:${group.endsOn}:`,
      });
      await conn.query(`UPDATE free_tier_players f SET reminded_at = UTC_TIMESTAMP() WHERE f.game_room_id = ? AND ${ALIKE_SQL} AND f.reminded_at IS NULL`, [group.room, ...alikeParams(group)]);
    });
  }
}

async function tellEnded() {
  const [groups] = await db.query(`SELECT DISTINCT ${ALIKE} FROM free_tier_players WHERE ended_told_at IS NULL AND ends_at <= UTC_TIMESTAMP()`);
  for (const group of groups) {
    await inTransaction(async (conn) => {
      await sendEndNotifications(conn, group.room, { ...group, restarts: Boolean(Number(group.restarts)) }, `${ALIKE_SQL} AND f.ended_told_at IS NULL AND f.ends_at <= UTC_TIMESTAMP()`, alikeParams(group), group.endsOn);
      await conn.query(`UPDATE free_tier_players f SET ended_told_at = UTC_TIMESTAMP() WHERE f.game_room_id = ? AND ${ALIKE_SQL} AND f.ended_told_at IS NULL AND f.ends_at <= UTC_TIMESTAMP()`, [group.room, ...alikeParams(group)]);
    });
  }
}

async function closePrograms() {
  const [rooms] = await db.query('SELECT game_room_id AS id FROM tier_welcome_month WHERE enabled = 1 AND ends_at <= UTC_TIMESTAMP()');
  for (const room of rooms) {
    await inTransaction(async (conn) => {
      const settings = await readSettings(conn, room.id);
      const [ended] = await conn.query('UPDATE tier_welcome_month SET enabled = 0, ended_at = UTC_TIMESTAMP() WHERE game_room_id = ? AND enabled = 1 AND ends_at <= UTC_TIMESTAMP()', [room.id]);
      if (!ended.affectedRows) return;
      const left = await countFree(conn, room.id);
      await notifySupervisors({
        connection: conn,
        gameRoomId: room.id,
        title: `${settings.name} ended`,
        message: `${say(settings.name, 'has', 'have')} ended for new players. ${left ? `${left} ${left === 1 ? 'player still has' : 'players still have'} free days of their own.` : 'Players now show the tier their deposits earned.'}`,
        eventKey: `tier-welcome:ended:${settings.endsOn}:${Date.now()}`,
        actionUrl: '/supervisor/tiers',
        metadata: { kind: 'tier_welcome', actionLabel: 'Open Tier configuration' },
      });
      await writeAuditLog({ name: 'System', role: 'system', gameRoomId: room.id }, 'tier_welcome_month_ended', 'tier_configuration', null, { reason: 'end_date_reached' }, conn);
    });
  }
}

// How many approved players have free days now.
async function countFree(conn, gameRoomId) {
  const [[{ total }]] = await conn.query(
    `SELECT COUNT(DISTINCT f.phone) AS total FROM free_tier_players f JOIN applications a ON a.phone = f.phone AND a.game_room_id = f.game_room_id AND a.status = 'approved'
     WHERE f.game_room_id = ? AND f.ends_at > UTC_TIMESTAMP()`, [gameRoomId],
  );
  return Number(total);
}

// Tells players that their free days have begun, and what they get in them.
async function welcomePlayers(conn, gameRoomId, { tier, restarts, text, keyPrefix, phones = null }) {
  const offers = await welcomeOffers(conn, gameRoomId, tier);
  await notifyAllPlayers(conn, {
    gameRoomId,
    title: `Welcome to ${tier}!`,
    // A player whose tier is held down by hand does not get the Diamond rewards.
    messageSql: `CONCAT(?, '.', IF(${HELD_DOWN_SQL}, '', ?), ' Keep playing to earn your own tier.')`,
    params: [text, offers.length ? ` You get ${offers.join(' and ')}.` : ''],
    whereSql: `${liftedOnly({ tier, restarts })}${phones ? ' AND a.phone IN (?)' : ''}`,
    whereParams: phones ? [phones] : [],
    keyPrefix,
    type: 'success',
  });
}

// Switches it on from `startedAt`: `days` for each player, and until the end of `endsOn` for new ones.
async function startMonth(conn, { gameRoomId, tier, startedAt, days, endsOn, startedBy }) {
  const restarts = restartsFor(tier, days);
  const name = nameOf(tier, days, restarts);
  const lastDay = lastDayOf(easternDateString(startedAt), days);
  await conn.query(
    `UPDATE tier_welcome_month
     SET tier = ?, restarts = ?, days = ?, enabled = 1, started_at = ?, started_by = ?, ends_on = ?, ends_at = ?, ended_at = NULL,
         planned_starts_on = NULL, planned_ends_on = NULL, planned_by = NULL
     WHERE game_room_id = ?`,
    [tier, restarts, days, utcSql(startedAt), startedBy, endsOn, utcSql(easternMidnightUtc(addDays(endsOn, 1))), gameRoomId],
  );
  await giveFreeDays(conn, gameRoomId, { atStart: true, now: startedAt });
  const stamp = Date.now();
  await welcomePlayers(conn, gameRoomId, {
    tier, restarts, keyPrefix: `tier-welcome:start:${stamp}:`,
    text: `${restarts ? 'Everyone is Diamond' : `You are ${tier} for free`} for our ${name}, until ${dateLabel(lastDay)}`,
  });
  await notifySupervisors({
    connection: conn,
    gameRoomId,
    title: `${name} started`,
    message: `${name} switched on by ${startedBy}: ${days} ${days === 1 ? 'day' : 'days'} for each player. New players get it until ${dateLabel(endsOn)}.`,
    eventKey: `tier-welcome:started:${stamp}`,
    actionUrl: '/supervisor/tiers',
    metadata: { kind: 'tier_welcome', actionLabel: 'Open Tier configuration' },
  });
}

// Starts the months whose planned day has come, counted from that day's midnight even when this
// runs a little late.
async function startPlannedMonths({ now = new Date() } = {}) {
  const today = easternDateString(now);
  const [due] = await db.query('SELECT game_room_id AS id FROM tier_welcome_month WHERE planned_starts_on <= ?', [today]);
  for (const room of due) {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[plan]] = await conn.query(
        `SELECT DATE_FORMAT(planned_starts_on, '%Y-%m-%d') AS startsOn, DATE_FORMAT(planned_ends_on, '%Y-%m-%d') AS endsOn, planned_by AS plannedBy, planned_tier AS tier, planned_days AS days
         FROM tier_welcome_month WHERE game_room_id = ? AND planned_starts_on <= ? FOR UPDATE`,
        [room.id, today],
      );
      if (plan) {
        await startMonth(conn, { gameRoomId: room.id, tier: plan.tier, startedAt: easternMidnightUtc(plan.startsOn), days: plan.days, endsOn: plan.endsOn, startedBy: plan.plannedBy });
        await writeAuditLog({ name: 'System', role: 'system', gameRoomId: room.id }, 'tier_welcome_month_started', 'tier_configuration', null, { ...plan }, conn);
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback().catch(() => {});
      console.error('planned Diamond Welcome Month failed to start:', error);
    } finally {
      conn.release();
    }
  }
}

// Up to 3 days before a planned month, and again on the last day: tells the players whose account
// is not set up yet what is left to do. One message each, however often this runs.
const NO_PHOTO = "NOT EXISTS (SELECT 1 FROM customers c WHERE c.phone = a.phone AND c.profile_image_key IS NOT NULL AND c.profile_image_key <> '')";
const NO_BIRTHDAY = `(NOT EXISTS (SELECT 1 FROM customer_birthdays b WHERE b.customer_phone = a.phone AND b.game_room_id = a.game_room_id)
  AND NOT EXISTS (SELECT 1 FROM birthday_verifications v WHERE v.customer_phone = a.phone AND v.game_room_id = a.game_room_id AND v.status = 'pending'))`;

async function remindBeforePlannedMonths({ now = new Date() } = {}) {
  const today = easternDateString(now);
  const [rooms] = await db.query(
    `SELECT game_room_id AS id, DATE_FORMAT(planned_starts_on, '%Y-%m-%d') AS startsOn, planned_days AS days, planned_tier AS tier FROM tier_welcome_month
     WHERE planned_starts_on > ? AND planned_starts_on <= ?`,
    [today, addDays(today, REMINDER_DAYS)],
  );
  for (const room of rooms) {
    const wait = Math.round((Date.parse(room.startsOn) - Date.parse(today)) / DAY_MS);
    const noBirthday = await isFeatureOn(room.id, 'birthday_freeplay') ? NO_BIRTHDAY : 'FALSE';
    await notifyAllPlayers(db, {
      gameRoomId: room.id,
      title: wait === 1 ? `${room.tier} starts tomorrow` : `${wait} days until you are ${room.tier}`,
      messageSql: `CONCAT('Get your account ready for ${nameOf(room.tier, room.days)}: ',
        CASE WHEN ${NO_PHOTO} AND ${noBirthday} THEN 'add your photo and set up your birthday freeplay.'
             WHEN ${NO_PHOTO} THEN 'add your photo.'
             ELSE 'set up your birthday freeplay.' END)`,
      whereSql: `NOT ${HELD_DOWN_SQL} AND (${NO_PHOTO} OR ${noBirthday}) AND ${liftedOnly({ tier: room.tier, restarts: restartsFor(room.tier, room.days) })}`,
      keyPrefix: `tier-welcome:soon${wait === 1 ? 1 : REMINDER_DAYS}:${room.startsOn}:`,
      actionUrl: '/customer',
      actionLabel: 'Finish setup',
    });
  }
}

// Awaited before the server takes requests, so a month that began while it was off is on.
async function startWelcomeMonthJobs() {
  const startPlanned = () => startPlannedMonths().catch((error) => console.error('planned Diamond Welcome Month check failed:', error));
  await startPlanned();
  setInterval(startPlanned, PLAN_CHECK_SECONDS * 1000).unref();
  const runJobs = () => {
    runWelcomeMonthJobs();
    remindBeforePlannedMonths().catch((error) => console.error('Diamond Welcome Month reminder failed:', error));
  };
  runJobs();
  const timer = setInterval(runJobs, 5 * 60 * 1000);
  timer.unref();
}

// ---------- Supervisors ----------

function validateEndDate(endsOn, startsOn = easternDateString()) {
  if (!isDateString(endsOn)) return 'Choose a valid end date.';
  const planned = startsOn > easternDateString();
  if (endsOn < startsOn) return `The end date cannot be before ${planned ? 'the start date' : 'today'}.`;
  if (endsOn > addDays(startsOn, MAX_LENGTH_DAYS)) return `The end date can be at most ${MAX_LENGTH_DAYS} days ${planned ? 'after the start date' : 'away'}.`;
  return null;
}

function validateStartDate(startsOn) {
  if (!isDateString(startsOn)) return 'Choose a valid start date.';
  const today = easternDateString();
  if (startsOn < today) return 'The start date cannot be before today.';
  if (startsOn > addDays(today, MAX_PLAN_DAYS)) return `The start date can be at most ${MAX_PLAN_DAYS} days away.`;
  return null;
}

function actorName(user) {
  return String(user?.name || user?.username || 'Supervisor').trim().slice(0, 120);
}

async function supervisorView(gameRoomId) {
  const settings = await readSettings(db, gameRoomId);
  const [[players]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN COALESCE(${shownTierSql()}, 'Bronze') = twm.tier THEN 1 ELSE 0 END) AS lifted,
            SUM(CASE WHEN a.submitted_at >= NOW() - INTERVAL 1 DAY THEN 1 ELSE 0 END) AS joinedLastDay
     FROM applications a LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     JOIN tier_welcome_month twm ON twm.game_room_id = a.game_room_id
     WHERE a.status = 'approved' AND a.game_room_id = ?`,
    [gameRoomId],
  );
  const [earned] = await db.query(
    `SELECT ${earnedTierSql()} AS tier, COUNT(*) AS count
     FROM applications a LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     WHERE a.status = 'approved' AND a.game_room_id = ? GROUP BY tier`,
    [gameRoomId],
  );
  const earnedCounts = Object.fromEntries(TIERS.map((tier) => [tier, 0]));
  earned.forEach((row) => { if (row.tier in earnedCounts) earnedCounts[row.tier] = Number(row.count); });
  const today = easternDateString();
  return {
    settings,
    periodDays: await getPeriodDays(db, gameRoomId),
    today,
    players: {
      total: Number(players.total || 0),
      free: await countFree(db, gameRoomId),
      lifted: settings.active ? Number(players.lifted || 0) : 0,
      joinedLastDay: Number(players.joinedLastDay || 0),
    },
    earnedCounts,
  };
}

const router = express.Router();

router.get('/', requireSupervisorAuth, async (req, res) => {
  try {
    return res.json({ success: true, ...(await supervisorView(requestRoomId(req))) });
  } catch (error) {
    console.error('load Diamond Welcome Month failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the free tier.' });
  }
});

// Starts the month today, or saves (or changes) the plan for a later day.
router.post('/start', requireSupervisorAuth, requireMaster, express.json({ limit: '1kb' }), async (req, res) => {
  const tier = String(req.body?.tier || 'Diamond');
  if (!FREE_TIERS.includes(tier)) return res.status(400).json({ success: false, code: 'INVALID_TIER', message: 'Choose Silver, Gold or Diamond.' });
  const days = req.body?.days;
  if (!Number.isInteger(days) || days < 1 || days > MAX_LENGTH_DAYS) return res.status(400).json({ success: false, code: 'INVALID_LENGTH', message: `Enter 1 to ${MAX_LENGTH_DAYS} days.` });
  const startsOn = String(req.body?.startsOn || easternDateString());
  const startProblem = validateStartDate(startsOn);
  // New players get it as long as the first ones have it, unless another last day is chosen.
  const endsOn = String(req.body?.endsOn || (startProblem ? '' : lastDayOf(startsOn, days)));
  const problem = startProblem || validateEndDate(endsOn, startsOn);
  if (problem) return res.status(400).json({ success: false, code: startProblem ? 'INVALID_START_DATE' : 'INVALID_END_DATE', message: problem });

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const gameRoomId = requestRoomId(req);
    // Locked, so a plan that starts right now and this change cannot cross.
    await conn.query('SELECT game_room_id FROM tier_welcome_month WHERE game_room_id = ? FOR UPDATE', [gameRoomId]);
    if ((await readSettings(conn, gameRoomId)).active) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'ALREADY_ON', message: 'A free tier is already on. Switch it off first.' });
    }
    const by = actorName(req.user);
    if (startsOn > easternDateString()) {
      await conn.query(
        'UPDATE tier_welcome_month SET planned_starts_on = ?, planned_ends_on = ?, planned_by = ?, planned_tier = ?, planned_days = ? WHERE game_room_id = ?',
        [startsOn, endsOn, by, tier, days, gameRoomId],
      );
      const name = nameOf(tier, days);
      await notifySupervisors({
        connection: conn,
        gameRoomId,
        title: `${name} planned`,
        message: `${name} will start on ${dateLabel(startsOn)}: ${days} ${days === 1 ? 'day' : 'days'} for each player, set by ${by}.`,
        eventKey: `tier-welcome:planned:${Date.now()}`,
        actionUrl: '/supervisor/tiers',
        metadata: { kind: 'tier_welcome', actionLabel: 'Open Tier configuration' },
      });
      await writeAuditLog(req.user, 'tier_welcome_month_planned', 'tier_configuration', null, { tier, days, startsOn, endsOn }, conn);
    } else {
      await startMonth(conn, { gameRoomId, tier, startedAt: new Date(), days, endsOn, startedBy: by });
      await writeAuditLog(req.user, 'tier_welcome_month_started', 'tier_configuration', null, { tier, days, endsOn }, conn);
    }
    await conn.commit();
    return res.json({ success: true, ...(await supervisorView(requestRoomId(req))) });
  } catch (error) {
    await conn.rollback();
    console.error('start Diamond Welcome Month failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to start the free tier.' });
  } finally {
    conn.release();
  }
});

router.put('/', requireSupervisorAuth, requireMaster, express.json({ limit: '1kb' }), async (req, res) => {
  const endsOn = String(req.body?.endsOn || '');
  const problem = validateEndDate(endsOn);
  if (problem) return res.status(400).json({ success: false, code: 'INVALID_END_DATE', message: problem });

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const gameRoomId = requestRoomId(req);
    const settings = await readSettings(conn, gameRoomId);
    if (!settings.active) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'NOT_ON', message: 'No free tier is on.' });
    }
    if (settings.endsOn === endsOn) {
      await conn.rollback();
      return res.json({ success: true, ...(await supervisorView(requestRoomId(req))) });
    }
    const endsAt = easternMidnightUtc(addDays(endsOn, 1));
    // Only the last day on which a new player still gets it: nobody's own days change.
    await conn.query('UPDATE tier_welcome_month SET ends_on = ?, ends_at = ? WHERE game_room_id = ?', [endsOn, utcSql(endsAt), gameRoomId]);
    await notifySupervisors({
      connection: conn,
      gameRoomId,
      title: `${settings.name}: last day changed`,
      message: `New players now get ${settings.name} until ${dateLabel(endsOn)} (was ${settings.endsOnLabel}), changed by ${actorName(req.user)}.`,
      eventKey: `tier-welcome:changed:${Date.now()}`,
      actionUrl: '/supervisor/tiers',
      metadata: { kind: 'tier_welcome', actionLabel: 'Open Tier configuration' },
    });
    await writeAuditLog(req.user, 'tier_welcome_month_end_changed', 'tier_configuration', null, { from: settings.endsOn, to: endsOn }, conn);
    await conn.commit();
    return res.json({ success: true, ...(await supervisorView(requestRoomId(req))) });
  } catch (error) {
    await conn.rollback();
    console.error('change Diamond Welcome Month end failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change the end date.' });
  } finally {
    conn.release();
  }
});

// Switches the month off, or cancels a planned one.
router.post('/stop', requireSupervisorAuth, requireMaster, async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const gameRoomId = requestRoomId(req);
    await conn.query('SELECT game_room_id FROM tier_welcome_month WHERE game_room_id = ? FOR UPDATE', [gameRoomId]);
    const settings = await readSettings(conn, gameRoomId);
    if (settings.planned) {
      const { startsOn, endsOn } = settings.planned;
      await conn.query('UPDATE tier_welcome_month SET planned_starts_on = NULL, planned_ends_on = NULL, planned_by = NULL WHERE game_room_id = ?', [gameRoomId]);
      await writeAuditLog(req.user, 'tier_welcome_month_plan_cancelled', 'tier_configuration', null, { startsOn, endsOn }, conn);
      await conn.commit();
      return res.json({ success: true, ...(await supervisorView(gameRoomId)) });
    }
    if (!settings.active) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'NOT_ON', message: 'No free tier is on.' });
    }
    await conn.query('UPDATE tier_welcome_month SET enabled = 0, ended_at = UTC_TIMESTAMP() WHERE game_room_id = ?', [gameRoomId]);
    // Everyone's own days of it end now.
    const program = utcSql(new Date(settings.startedAt));
    const stopped = new Date();
    const [mine] = await conn.query('SELECT phone FROM free_tier_players WHERE game_room_id = ? AND program_started_at = ? AND ends_at > UTC_TIMESTAMP()', [gameRoomId, program]);
    await conn.query(
      'UPDATE free_tier_players SET ends_at = ?, to_eastern = ?, ends_on = ?, ended_told_at = UTC_TIMESTAMP() WHERE game_room_id = ? AND program_started_at = ? AND ends_at > UTC_TIMESTAMP()',
      [utcSql(stopped), toEasternWallTime(stopped.toISOString()), easternDateString(stopped), gameRoomId, program],
    );
    await recountPlayers(conn, gameRoomId, { phones: mine.map((row) => row.phone) });
    const stamp = Date.now();
    await sendEndNotifications(conn, gameRoomId, settings, 'f.program_started_at = ? AND f.ends_at = ?', [program, utcSql(stopped)], stamp);
    await notifySupervisors({
      connection: conn,
      gameRoomId,
      title: `${settings.name} switched off`,
      message: `${say(settings.name, 'was', 'were')} switched off early by ${actorName(req.user)}. Players now show the tier they earned.`,
      eventKey: `tier-welcome:stopped:${stamp}`,
      actionUrl: '/supervisor/tiers',
      metadata: { kind: 'tier_welcome', actionLabel: 'Open Tier configuration' },
    });
    await writeAuditLog(req.user, 'tier_welcome_month_stopped', 'tier_configuration', null, { plannedEnd: settings.endsOn }, conn);
    await conn.commit();
    return res.json({ success: true, ...(await supervisorView(requestRoomId(req))) });
  } catch (error) {
    await conn.rollback();
    console.error('stop Diamond Welcome Month failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to switch off the free tier.' });
  } finally {
    conn.release();
  }
});

module.exports = {
  router,
  shownTierSql,
  overrideAppliesSql,
  earnedTierSql,
  freeTierNow,
  giveFreeDays,
  liftedTier, seenTier,
  nameOf,
  customerWelcomeStatus,
  startWelcomeMonthJobs,
  runWelcomeMonthJobs,
  startPlannedMonths,
  plannedMonth,
  remindBeforePlannedMonths,
  easternMidnightUtc,
  validateEndDate,
  validateStartDate,
};
