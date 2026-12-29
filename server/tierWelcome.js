const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { notifySupervisors } = require('./notificationService');
const { easternDateString, addDays } = require('./easternTime');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { isFeatureOn } = require('./roomFeatures');
const { startTierDay, recountPlayers, getWelcomeWindow } = require('./tierPeriod');

// The free tier: while a supervisor has it switched on, every player is at least Silver, Gold or
// Diamond (their choice) until the end date, for days or months. It only ever lifts a player.
//
// Diamond for a month or more is the Diamond Welcome Month, and does one thing more: deposits are counted underneath, so when it ends each player
// moves to the tier their deposits between its first and last day earned, and keeps it for 29
// days more (see tierPeriod.js). A tier set by hand still wins throughout.
// Each game room has its own settings row (keyed by game_room_id) and switches the month on
// for its own players only. Rows store moments in UTC; the end date is an Eastern date and
// the month runs to the end of that day in Eastern time.
//
// It starts at once, or on a later day: the planned_ columns hold that plan, and a timed check
// starts the month at midnight Eastern. Until then players and the sign-up page see a countdown;
// tiers and rewards stay as they are.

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
const daysOf = (startsOn, endsOn) => Math.round((Date.parse(endsOn) - Date.parse(startsOn)) / DAY_MS) + 1;
// Only the Diamond Welcome Month starts everyone's deposits from $0: a few days must not.
const restartsFor = (tier, startsOn, endsOn) => tier === 'Diamond' && daysOf(startsOn, endsOn) >= MONTH_DAYS;

// What it is called: "Diamond Welcome Month", "Silver Month", "Gold Days"...
function nameOf(tier, startsOn, endsOn, restarts = restartsFor(tier, startsOn, endsOn)) {
  if (restarts) return 'Diamond Welcome Month';
  const days = daysOf(startsOn, endsOn);
  return `${tier} ${days <= 1 ? 'Day' : days < MONTH_DAYS ? 'Days' : days <= 32 ? 'Month' : 'Months'}`;
}
const say = (name, one, many) => `${name} ${/s$/.test(name) ? many : one}`;

// The order of the free tier that is on right now, 1 when none is. Used inside SQL everywhere a
// player's tier is shown, so every screen agrees and it ends on time by itself. `roomSql` is SQL
// for the game room to check (a column or a placeholder).
const freeRankSql = (roomSql) => `COALESCE((SELECT twm.tier + 0 FROM tier_welcome_month twm
  WHERE twm.game_room_id = ${roomSql} AND twm.enabled = 1 AND twm.ends_at > UTC_TIMESTAMP()), 1)`;

const columnsOf = (alias) => (name) => (alias ? `${alias}.${name}` : name);
const roomOf = (alias) => (alias ? `${alias}.game_room_id` : 'customer_usage.game_room_id');
const earnedRankSql = (alias) => `COALESCE(${columnsOf(alias)('reward_tier')} + 0, 1)`;
const liftedRankSql = (alias) => `GREATEST(${earnedRankSql(alias)}, ${freeRankSql(roomOf(alias))})`;

// A tier set by hand is always lower than what the player had earned. It holds them down, never
// up: when their period is over and they earn less, it waits until they earn more again.
const heldSql = (alias, rankSql) => `ELT(LEAST(COALESCE(${columnsOf(alias)('tier_override')} + 0, ${TIERS.length}), ${rankSql}), ${TIERS.map((tier) => `'${tier}'`).join(', ')})`;

// True when a hand-set tier decides what the player is shown right now.
const overrideAppliesSql = (alias = 'u') => `(${columnsOf(alias)('tier_override')} IS NOT NULL AND ${columnsOf(alias)('tier_override')} + 0 <= ${liftedRankSql(alias)})`;

// The tier a player is shown: the higher of what their volume earned and the free tier of that
// membership's game room, held down by a hand-set tier. `alias` is the customer_usage table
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

// One month after `dateString`, kept inside the month (Jan 31 -> Feb 28).
function oneMonthAfter(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const target = new Date(Date.UTC(year, month, Math.min(day, lastDay)));
  return target.toISOString().slice(0, 10);
}

function dateLabel(dateString) {
  return new Date(`${dateString}T12:00:00.000Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

async function readSettings(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT enabled, tier, restarts, planned_tier AS plannedTier, DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn,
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
  const startedOn = row.startedAt ? easternDateString(fromUtcSql(row.startedAt)) : null;
  return {
    enabled: Boolean(Number(row.enabled)),
    active,
    tier: row.tier,
    restarts,
    name: startedOn && row.endsOn ? nameOf(row.tier, startedOn, row.endsOn, restarts) : null,
    endsOn: row.endsOn,
    endsOnLabel: row.endsOn ? dateLabel(row.endsOn) : null,
    endsAt: endsAt ? endsAt.toISOString() : null,
    startedAt: row.startedAt ? fromUtcSql(row.startedAt).toISOString() : null,
    startedBy: row.startedBy,
    daysLeft: active && endsAt ? Math.max(1, Math.ceil((endsAt.getTime() - Date.now()) / 86400000)) : 0,
    planned: !active && row.plannedStartsOn ? {
      tier: row.plannedTier,
      restarts: restartsFor(row.plannedTier, row.plannedStartsOn, row.plannedEndsOn),
      name: nameOf(row.plannedTier, row.plannedStartsOn, row.plannedEndsOn),
      startsOn: row.plannedStartsOn,
      startsOnLabel: dateLabel(row.plannedStartsOn),
      endsOn: row.plannedEndsOn,
      endsOnLabel: dateLabel(row.plannedEndsOn),
      by: row.plannedBy,
    } : null,
  };
}

// The free tier that is on in a room now, or null.
async function freeTierNow(conn, gameRoomId) {
  const [[row]] = await conn.query('SELECT tier FROM tier_welcome_month WHERE game_room_id = ? AND enabled = 1 AND ends_at > UTC_TIMESTAMP()', [gameRoomId]);
  return row?.tier || null;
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
    endsOn: planned.endsOn,
    startsAt: easternMidnightUtc(planned.startsOn).toISOString(),
    offers: await welcomeOffers(conn, gameRoomId, planned.tier, planned.startsOn),
  };
}

// What a customer's screens need in the room they are signed in to: whether it is on,
// when it ends and their earned tier. tierUntil is the last day that tier is kept.
async function customerWelcomeStatus(phone, gameRoomId, conn = db) {
  if (!gameRoomId) return { active: false };
  const settings = await readSettings(conn, gameRoomId);
  if (!settings.active) {
    if (!settings.planned) return { active: false };
    // A tier set by hand still wins during the month, so that player gets no countdown.
    const [[held]] = await conn.query('SELECT tier_override AS tier, reward_tier AS earned FROM customer_usage WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    // Nor does one whose own tier is already as high.
    const { planned } = settings;
    return held?.tier || (!planned.restarts && rank(held?.earned) >= rank(planned.tier)) ? { active: false } : { active: false, planned: await plannedMonth(gameRoomId, conn) };
  }
  const welcome = await getWelcomeWindow(conn, gameRoomId);
  const [[usage]] = await conn.query(
    `SELECT ${earnedTierSql('')} AS earnedTier FROM customer_usage WHERE phone = ? AND game_room_id = ?`,
    [phone, gameRoomId],
  );
  // It changes nothing for a player whose own tier is as high.
  if (!settings.restarts && rank(usage?.earnedTier) >= rank(settings.tier)) return { active: false };
  return {
    active: true,
    tier: settings.tier,
    name: settings.name,
    restarts: settings.restarts,
    endsOn: settings.endsOn,
    endsOnLabel: settings.endsOnLabel,
    endsAt: settings.endsAt,
    startedAt: settings.startedAt,
    daysLeft: settings.daysLeft,
    earnedTier: usage?.earnedTier || 'Bronze',
    tierUntil: settings.restarts ? welcome.keptUntil : null,
  };
}

// Sends one notification to every approved player of one game room. `messageSql` may use
// u (customer_usage); `whereSql` narrows it to some players and may also use a (applications).
async function notifyAllPlayers(conn, {
  gameRoomId, title, messageSql, params = [], keyPrefix, type = 'info', whereSql = 'TRUE', actionUrl = '/customer/tiers', actionLabel = 'View my tier',
}) {
  await conn.query(
    `INSERT INTO notifications
       (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
     SELECT 'customer', a.phone, ?, ${messageSql}, ?, LEFT(CONCAT(?, a.phone), 128), ?, ?, a.game_room_id
     FROM applications a
     LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     WHERE a.status = 'approved' AND a.game_room_id = ? AND (${whereSql})
     ON DUPLICATE KEY UPDATE id = id`,
    [title, ...params, type, keyPrefix, actionUrl, JSON.stringify({ kind: 'tier_welcome', actionLabel }), gameRoomId],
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

async function sendEndNotifications(conn, gameRoomId, stamp) {
  const settings = await readSettings(conn, gameRoomId);
  if (!settings.restarts) {
    await notifyAllPlayers(conn, {
      gameRoomId,
      title: say(settings.name, 'has ended', 'have ended'),
      messageSql: `CONCAT('You are now ', ${earnedTierSql()}, ', the tier your deposits earned. New deposits can move you up.')`,
      whereSql: liftedOnly(settings),
      keyPrefix: `tier-welcome:end:${stamp}:`,
    });
    return;
  }
  const { keptUntil } = await getWelcomeWindow(conn, gameRoomId);
  await notifyAllPlayers(conn, {
    gameRoomId,
    title: 'Diamond Welcome Month has ended',
    messageSql: `CASE ${earnedTierSql()}
      WHEN 'Diamond' THEN CONCAT('Your deposits earned Diamond, so you stay Diamond until ', ?, '. Well played!')
      WHEN 'Bronze' THEN 'You are now Bronze. Every deposit moves you up.'
      ELSE CONCAT('You are now ', ${earnedTierSql()}, ', the tier your deposits earned. You keep it until ', ?, ', and new deposits can move you up.') END`,
    params: [dateLabel(keptUntil), dateLabel(keptUntil)],
    keyPrefix: `tier-welcome:end:${stamp}:`,
  });
}

// Runs every few minutes for each game room with the month on: the 3-days-left reminder,
// and the end of the month.
async function runWelcomeMonthJobs() {
  let rooms = [];
  try {
    [rooms] = await db.query('SELECT game_room_id FROM tier_welcome_month WHERE enabled = 1');
    // The new day first, so the messages below give the right tiers.
    if (rooms.length) await startTierDay();
  } catch (error) {
    console.error('Diamond Welcome Month job failed:', error);
    return;
  }
  for (const room of rooms) {
    await runWelcomeMonthJobsForRoom(Number(room.game_room_id));
  }
}

async function runWelcomeMonthJobsForRoom(gameRoomId) {
  const conn = await db.getConnection();
  try {
    const [reminder] = await conn.query(
      `UPDATE tier_welcome_month SET reminder_sent_at = UTC_TIMESTAMP()
       WHERE game_room_id = ? AND enabled = 1 AND reminder_sent_at IS NULL
         AND ends_at > UTC_TIMESTAMP() AND ends_at <= UTC_TIMESTAMP() + INTERVAL ${REMINDER_DAYS} DAY`,
      [gameRoomId],
    );
    if (reminder.affectedRows) {
      const settings = await readSettings(conn, gameRoomId);
      await notifyAllPlayers(conn, {
        gameRoomId,
        title: `${REMINDER_DAYS} days left of ${settings.tier}`,
        messageSql: `CASE WHEN ${earnedTierSql()} = 'Diamond'
            THEN CONCAT(?, '. You earned Diamond, so you stay Diamond.')
            ELSE CONCAT(?, '. You will then move to ', ${earnedTierSql()}, '. Deposits until then can earn you a higher tier.') END`,
        params: Array(2).fill(`Your ${say(settings.name, 'ends', 'end')} on ${settings.endsOnLabel}`),
        whereSql: liftedOnly(settings),
        keyPrefix: `tier-welcome:reminder:${settings.endsOn}:`,
      });
    }

    const [[ending]] = await conn.query(
      `SELECT DATE_FORMAT(ends_at, '%Y%m%d%H%i%s') AS stamp FROM tier_welcome_month
       WHERE game_room_id = ? AND enabled = 1 AND ends_at <= UTC_TIMESTAMP()`,
      [gameRoomId],
    );
    if (ending) {
      const [ended] = await conn.query(
        'UPDATE tier_welcome_month SET enabled = 0, ended_at = UTC_TIMESTAMP() WHERE game_room_id = ? AND enabled = 1 AND ends_at <= UTC_TIMESTAMP()',
        [gameRoomId],
      );
      if (ended.affectedRows) {
        const { name, restarts } = await readSettings(conn, gameRoomId);
        await sendEndNotifications(conn, gameRoomId, ending.stamp);
        await notifySupervisors({
          connection: conn,
          gameRoomId,
          title: `${name} ended`,
          message: `${say(name, 'has', 'have')} ended. Players now show the tier their deposits earned${restarts ? ' during it' : ''}.`,
          eventKey: `tier-welcome:ended:${ending.stamp}`,
          actionUrl: '/supervisor/tiers',
          metadata: { kind: 'tier_welcome', actionLabel: 'Open Tier configuration' },
        });
        await writeAuditLog({ name: 'System', role: 'system', gameRoomId }, 'tier_welcome_month_ended', 'tier_configuration', null, { reason: 'end_date_reached' }, conn);
      }
    }
  } catch (error) {
    console.error('Diamond Welcome Month job failed:', error);
  } finally {
    conn.release();
  }
}

// Switches the month on from `startedAt` until the end of `endsOn`, and tells everyone.
async function startMonth(conn, { gameRoomId, tier, startedAt, endsOn, startedBy }) {
  const startsOn = easternDateString(startedAt);
  const restarts = restartsFor(tier, startsOn, endsOn);
  const name = nameOf(tier, startsOn, endsOn, restarts);
  // MySQL sets these from left to right: the last month that restarted everyone is kept first.
  await conn.query(
    `UPDATE tier_welcome_month
     SET counted_started_at = IF(restarts, started_at, counted_started_at),
         counted_ended_at = IF(restarts, COALESCE(ended_at, ends_at), counted_ended_at),
         counted_ends_on = IF(restarts, ends_on, counted_ends_on),
         tier = ?, restarts = ?, enabled = 1, started_at = ?, started_by = ?, ends_on = ?, ends_at = ?, reminder_sent_at = ?, ended_at = NULL,
         planned_starts_on = NULL, planned_ends_on = NULL, planned_by = NULL
     WHERE game_room_id = ?`,
    // Too short for a "3 days left" reminder: it counts as sent.
    [tier, restarts, utcSql(startedAt), startedBy, endsOn, utcSql(easternMidnightUtc(addDays(endsOn, 1))), daysOf(startsOn, endsOn) <= REMINDER_DAYS + 1 ? utcSql(startedAt) : null, gameRoomId],
  );
  // Everyone starts from $0: only its own deposits decide the tier when it ends.
  if (restarts) await recountPlayers(conn, gameRoomId);
  const stamp = Date.now();
  const offers = await welcomeOffers(conn, gameRoomId, tier);
  await notifyAllPlayers(conn, {
    gameRoomId,
    title: `Welcome to ${tier}!`,
    // A player whose tier is held down by hand does not get the Diamond rewards.
    messageSql: "CONCAT(?, '.', IF(u.tier_override IS NULL, ?, ''), ' Keep playing to earn your own tier.')",
    params: [`${restarts ? 'Everyone is Diamond' : `You are ${tier} for free`} for our ${name}, until ${dateLabel(endsOn)}`, offers.length ? ` You get ${offers.join(' and ')}.` : ''],
    whereSql: liftedOnly({ tier, restarts }),
    keyPrefix: `tier-welcome:start:${stamp}:`,
    type: 'success',
  });
  await notifySupervisors({
    connection: conn,
    gameRoomId,
    title: `${name} started`,
    message: `${name} switched on by ${startedBy}, until ${dateLabel(endsOn)}.`,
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
        `SELECT DATE_FORMAT(planned_starts_on, '%Y-%m-%d') AS startsOn, DATE_FORMAT(planned_ends_on, '%Y-%m-%d') AS endsOn, planned_by AS plannedBy, planned_tier AS tier
         FROM tier_welcome_month WHERE game_room_id = ? AND planned_starts_on <= ? FOR UPDATE`,
        [room.id, today],
      );
      if (plan) {
        await startMonth(conn, { gameRoomId: room.id, tier: plan.tier, startedAt: easternMidnightUtc(plan.startsOn), endsOn: plan.endsOn, startedBy: plan.plannedBy });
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
    `SELECT game_room_id AS id, DATE_FORMAT(planned_starts_on, '%Y-%m-%d') AS startsOn, DATE_FORMAT(planned_ends_on, '%Y-%m-%d') AS endsOn, planned_tier AS tier FROM tier_welcome_month
     WHERE planned_starts_on > ? AND planned_starts_on <= ?`,
    [today, addDays(today, REMINDER_DAYS)],
  );
  for (const room of rooms) {
    const days = Math.round((Date.parse(room.startsOn) - Date.parse(today)) / DAY_MS);
    const noBirthday = await isFeatureOn(room.id, 'birthday_freeplay') ? NO_BIRTHDAY : 'FALSE';
    await notifyAllPlayers(db, {
      gameRoomId: room.id,
      title: days === 1 ? `${room.tier} starts tomorrow` : `${days} days until you are ${room.tier}`,
      messageSql: `CONCAT('Get your account ready for ${nameOf(room.tier, room.startsOn, room.endsOn)}: ',
        CASE WHEN ${NO_PHOTO} AND ${noBirthday} THEN 'add your photo and set up your birthday freeplay.'
             WHEN ${NO_PHOTO} THEN 'add your photo.'
             ELSE 'set up your birthday freeplay.' END)`,
      whereSql: `u.tier_override IS NULL AND (${NO_PHOTO} OR ${noBirthday}) AND ${liftedOnly({ tier: room.tier, restarts: restartsFor(room.tier, room.startsOn, room.endsOn) })}`,
      keyPrefix: `tier-welcome:soon${days === 1 ? 1 : REMINDER_DAYS}:${room.startsOn}:`,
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
  const welcome = await getWelcomeWindow(db, gameRoomId);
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
    tierUntilLabel: settings.active && settings.restarts ? dateLabel(welcome.keptUntil) : null,
    defaultEndsOn: oneMonthAfter(today),
    today,
    players: {
      total: Number(players.total || 0),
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
  const endsOn = String(req.body?.endsOn || '');
  const startsOn = String(req.body?.startsOn || easternDateString());
  const startProblem = validateStartDate(startsOn);
  const problem = startProblem || validateEndDate(endsOn, startsOn);
  if (problem) return res.status(400).json({ success: false, code: startProblem ? 'INVALID_START_DATE' : 'INVALID_END_DATE', message: problem });

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const gameRoomId = requestRoomId(req);
    // Locked, so a plan that starts right now and this change cannot cross.
    await conn.query('SELECT game_room_id FROM tier_welcome_month WHERE game_room_id = ? FOR UPDATE', [gameRoomId]);
    if (await freeTierNow(conn, gameRoomId)) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'ALREADY_ON', message: 'A free tier is already on. Switch it off first.' });
    }
    const by = actorName(req.user);
    if (startsOn > easternDateString()) {
      await conn.query(
        'UPDATE tier_welcome_month SET planned_starts_on = ?, planned_ends_on = ?, planned_by = ?, planned_tier = ? WHERE game_room_id = ?',
        [startsOn, endsOn, by, tier, gameRoomId],
      );
      const name = nameOf(tier, startsOn, endsOn);
      await notifySupervisors({
        connection: conn,
        gameRoomId,
        title: `${name} planned`,
        message: `${name} will run from ${dateLabel(startsOn)} to ${dateLabel(endsOn)}, set by ${by}.`,
        eventKey: `tier-welcome:planned:${Date.now()}`,
        actionUrl: '/supervisor/tiers',
        metadata: { kind: 'tier_welcome', actionLabel: 'Open Tier configuration' },
      });
      await writeAuditLog(req.user, 'tier_welcome_month_planned', 'tier_configuration', null, { tier, startsOn, endsOn }, conn);
    } else {
      await startMonth(conn, { gameRoomId, tier, startedAt: new Date(), endsOn, startedBy: by });
      await writeAuditLog(req.user, 'tier_welcome_month_started', 'tier_configuration', null, { tier, endsOn }, conn);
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
    // A later end date earns players a fresh 3-days-left reminder.
    const resetReminder = endsAt.getTime() - Date.now() > REMINDER_DAYS * 86400000;
    await conn.query(
      `UPDATE tier_welcome_month SET ends_on = ?, ends_at = ?${resetReminder ? ', reminder_sent_at = NULL' : ''} WHERE game_room_id = ?`,
      [endsOn, utcSql(endsAt), gameRoomId],
    );
    // The earned tiers are kept for the rest of a period from the new last day.
    if (settings.restarts) await recountPlayers(conn, gameRoomId);
    await notifySupervisors({
      connection: conn,
      gameRoomId,
      title: `${settings.name}: end date changed`,
      message: `${settings.name} now ${/s$/.test(settings.name) ? 'end' : 'ends'} on ${dateLabel(endsOn)} (was ${settings.endsOnLabel}), changed by ${actorName(req.user)}.`,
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
    if (settings.restarts) await recountPlayers(conn, gameRoomId);
    const stamp = Date.now();
    await sendEndNotifications(conn, gameRoomId, stamp);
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
  liftedTier,
  nameOf,
  customerWelcomeStatus,
  startWelcomeMonthJobs,
  runWelcomeMonthJobs,
  startPlannedMonths,
  plannedMonth,
  remindBeforePlannedMonths,
  easternMidnightUtc,
  oneMonthAfter,
  validateEndDate,
  validateStartDate,
};
