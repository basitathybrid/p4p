const db = require('./db');
const { featureOnSql } = require('./roomFeatures');
const { createNotification } = require('./notificationService');
const { allowed, bonusStatus } = require('./bonusRules');
const { addDays, missionDayString, missionDayBounds, missionDayOfWallTime } = require('./easternTime');

// Only completed sends to a game room (with a GR Name) count toward transaction missions,
// the same rule as tier volume.
const MISSION_TRANSACTION_RULE = `LOWER(TRIM(transaction_type)) = 'send'
       AND LOWER(TRIM(transaction_status)) = 'completed'
       AND NULLIF(TRIM(gr_name), '') IS NOT NULL`;

function dateOffset(dateString, days) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function calculateLoginStreak(activityDates, today, afterDate = null) {
  const recordedDates = new Set(activityDates);
  let expectedDate = recordedDates.has(today) ? today : dateOffset(today, -1);
  if (!recordedDates.has(expectedDate)) return 0;

  let streak = 0;
  while (recordedDates.has(expectedDate) && (!afterDate || expectedDate > afterDate)) {
    streak += 1;
    expectedDate = dateOffset(expectedDate, -1);
  }
  return streak;
}

// A mission day runs 5 AM to 5 AM US Eastern (see easternTime.js), whatever the server or
// database time zone. `today` is the mission day to look at, named by the date it starts on.
// Missions, logins and points are counted per game room: a player in two rooms has two.
async function getCustomerMissionActivity(conn, phone, gameRoomId, today = missionDayString()) {
  const [dayStart, dayEnd] = missionDayBounds(today);
  const [transactionRows] = await conn.query(
    `SELECT COUNT(*) AS transaction_count
     FROM transactions
     WHERE phone = ? AND game_room_id = ?
       AND ${MISSION_TRANSACTION_RULE}
       AND transaction_datetime >= ?
       AND transaction_datetime < ?`,
    [phone, gameRoomId, dayStart, dayEnd],
  );
  const [loginRows] = await conn.query(
    `SELECT DATE_FORMAT(activity_date, "%Y-%m-%d") AS activity_date
     FROM customer_login_days
     WHERE phone = ? AND game_room_id = ? AND activity_date >= DATE_SUB(?, INTERVAL 100 YEAR)
     ORDER BY activity_date DESC`,
    [phone, gameRoomId, today],
  );
  const [awardRows] = await conn.query(
    `SELECT mission_id, DATE_FORMAT(MAX(activity_date), "%Y-%m-%d") AS last_award_date
     FROM customer_points_ledger
     WHERE phone = ? AND game_room_id = ? AND activity_date < ?
     GROUP BY mission_id`,
    [phone, gameRoomId, today],
  );
  const loginDates = loginRows.map((row) => row.activity_date);

  return {
    today,
    transactionCount: Number(transactionRows[0]?.transaction_count || 0),
    loginDates,
    loginStreak: calculateLoginStreak(loginDates, today),
    lastMissionAwards: new Map(awardRows.map((row) => [String(row.mission_id), row.last_award_date])),
  };
}

function getMissionProgress(mission, activity) {
  if (mission.mission_type !== 'Login Streak') return activity.transactionCount;
  return calculateLoginStreak(
    activity.loginDates,
    activity.today,
    activity.lastMissionAwards.get(String(mission.id)),
  );
}

const isTransactionMission = (mission) => mission.mission_type !== 'Login Streak';

// Credits the missions the customer has completed for the mission day activity.today.
// only: 'transactions' (the 5 AM upload), 'login' (logging in or opening the app) or null (both).
// Transaction missions are credited only by the upload, which brings in the P3M data.
async function awardCompletedMissions(conn, phone, gameRoomId, activity, { notify = false, only = null } = {}) {
  // Only the missions of this game room, and none while the room has Daily Missions
  // switched off.
  const [missions] = await conn.query(
    `SELECT id, title, mission_type, target, reward_points
     FROM daily_missions WHERE game_room_id = ? AND status = 'Active' AND deleted_at IS NULL
       AND ${featureOnSql('daily_missions.game_room_id', 'daily_missions')}`,
    [gameRoomId],
  );
  const missionsToCheck = missions.filter(
    (mission) => !only || (only === 'transactions') === isTransactionMission(mission),
  );
  const credited = [];
  let bonus = null;
  const [paid] = missionsToCheck.length ? await conn.query(
    'SELECT mission_id FROM customer_points_ledger WHERE phone = ? AND game_room_id = ? AND activity_date = ?',
    [phone, gameRoomId, activity.today],
  ) : [[]];
  // Already in the player's month: it must not be taken off what is left once more.
  const paidIds = new Set((paid || []).map((row) => String(row.mission_id)));

  for (const mission of missionsToCheck) {
    const progress = getMissionProgress(mission, activity);
    if (progress < Number(mission.target)) continue;
    if (mission.mission_type === 'Login Streak' && !activity.loginDates.includes(activity.today)) continue;
    if (paidIds.has(String(mission.id))) continue;

    // Locked, or this month's limit is reached: no points. While the day lasts it is tried again,
    // so a deposit that unlocks the player still brings today's points.
    bonus ||= await bonusStatus(conn, phone, gameRoomId);
    const points = allowed(bonus, Number(mission.reward_points));
    if (!points) continue;

    // Only "already credited for this mission and day" is skipped; any other refusal (such as a
    // player without an app login) is an error, not a silent no-op.
    const [result] = await conn.query(
      `INSERT INTO customer_points_ledger
         (phone, mission_id, points, activity_date, mission_title, game_room_id)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = id`,
      [phone, mission.id, points, activity.today, mission.title, gameRoomId],
    );
    if (result?.affectedRows) {
      credited.push({ ...mission, reward_points: points });
      if (bonus.leftPoints !== null) bonus = { ...bonus, leftPoints: bonus.leftPoints - points };
    }
  }

  if (!notify || missions.length === 0) return credited;

  if (only === 'transactions') {
    // The upload credits a mission day that has already ended: say what was credited for it.
    const dayLabel = new Date(`${activity.today}T12:00:00Z`).toLocaleDateString('en-US', {
      timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
    });
    for (const mission of credited) {
      await createNotification({
        connection: conn,
        gameRoomId,
        recipientRole: 'customer',
        recipientId: phone,
        title: 'Mission reward credited',
        message: `You completed "${mission.title}" on ${dayLabel}. ${mission.reward_points} points have been added to your balance.`,
        type: 'success',
        eventKey: `mission-credited:${phone}:${mission.id}:${activity.today}`,
        actionUrl: '/customer/missions',
        metadata: { cycleDate: activity.today, missionId: mission.id, points: Number(mission.reward_points) },
      });
    }
    return credited;
  }

  const [completedRows] = await conn.query(
    `SELECT mission_id FROM customer_points_ledger
     WHERE phone = ? AND game_room_id = ? AND activity_date = ?`,
    [phone, gameRoomId, activity.today],
  );
  const completedMissionIds = new Set(completedRows.map((row) => String(row.mission_id)));
  const remaining = missions.length - missions.filter((mission) => completedMissionIds.has(String(mission.id))).length;

  if (![0, 1, 2].includes(remaining)) return credited;

  const isComplete = remaining === 0;
  await createNotification({
    connection: conn,
    gameRoomId,
    recipientRole: 'customer',
    recipientId: phone,
    title: isComplete ? 'Daily reward credited' : 'Daily mission reminder',
    message: isComplete
      ? "Congratulations! You have completed today's missions and your daily reward has been credited."
      : `You're only ${remaining} mission${remaining === 1 ? '' : 's'} away from your daily reward. Complete ${remaining === 1 ? 'it' : 'them'} now!`,
    type: isComplete ? 'success' : 'info',
    eventKey: `daily-reward:${phone}:${activity.today}:${isComplete ? 'credited' : `remaining-${remaining}`}`,
    actionUrl: '/customer/missions',
    metadata: {
      cycleDate: activity.today,
      remainingMissions: remaining,
      rewardStatus: isComplete ? 'credited' : 'in_progress',
      actionLabel: isComplete
        ? 'View daily reward'
        : remaining === 2
          ? 'Continue missions'
          : 'Complete final mission',
    },
  });
  return credited;
}

// How many finished mission days an upload may still credit. The 5 AM upload credits the day
// that just ended; a late or re-sent file can still credit the day before it. Older files
// add their transactions but give no mission points.
const UPLOAD_CREDIT_DAYS = 2;

// Called by the P3M upload: credits transaction missions for each mission day the customer's
// new transactions fall in, using that day's full 5 AM to 5 AM window.
async function creditTransactionMissions(conn, phone, gameRoomId, transactionWallTimes, now = new Date()) {
  const currentDay = missionDayString(now);
  const oldestDay = addDays(currentDay, -UPLOAD_CREDIT_DAYS);
  const days = [...new Set(transactionWallTimes.map(missionDayOfWallTime).filter(Boolean))]
    .filter((day) => day >= oldestDay && day <= currentDay)
    .sort();
  const credited = [];
  for (const day of days) {
    const activity = await getCustomerMissionActivity(conn, phone, gameRoomId, day);
    const missions = await awardCompletedMissions(conn, phone, gameRoomId, activity, { notify: true, only: 'transactions' });
    credited.push(...missions.map((mission) => ({ day, missionId: mission.id })));
  }
  return credited;
}

// Mission points belong to the player's app login (customers). A player added without signing
// up in the app has none, so their transactions count for tiers but earn no mission points.
async function hasAppLogin(conn, phone) {
  const [rows] = await conn.query('SELECT 1 AS found FROM customers WHERE phone = ? LIMIT 1', [phone]);
  return rows.length > 0;
}

// Takes back transaction-mission points when completed deposits stop counting (refunded,
// reversed or failed after all). lost: [{ occurredAt, status }] wall times of those deposits.
// For each mission day they fall on, an award is removed only when this change is what broke
// it: the day's count is now below the mission's target but was at or above it with these
// deposits. Points earned under an older, higher target are left alone. The player is told.
// Returns [{ day, missionId, title, points }].
async function revokeTransactionMissions(conn, phone, gameRoomId, lost = []) {
  const lostByDay = new Map();
  for (const item of lost) {
    const day = missionDayOfWallTime(item.occurredAt);
    if (!day) continue;
    if (!lostByDay.has(day)) lostByDay.set(day, []);
    lostByDay.get(day).push(item);
  }
  const revoked = [];
  for (const [day, items] of [...lostByDay].sort(([a], [b]) => a.localeCompare(b))) {
    const [awards] = await conn.query(
      `SELECT ledger.id, ledger.mission_id, ledger.points, COALESCE(mission.title, ledger.mission_title) AS title,
              mission.target, mission.mission_type
       FROM customer_points_ledger ledger
       JOIN daily_missions mission ON mission.id = ledger.mission_id
       WHERE ledger.phone = ? AND ledger.game_room_id = ? AND ledger.activity_date = ?
         AND mission.mission_type <> 'Login Streak'
       FOR UPDATE`,
      [phone, gameRoomId, day],
    );
    if (!awards.length) continue;
    const { transactionCount } = await getCustomerMissionActivity(conn, phone, gameRoomId, day);
    for (const award of awards) {
      const target = Number(award.target);
      if (transactionCount >= target || transactionCount + items.length < target) continue;
      await conn.query('DELETE FROM customer_points_ledger WHERE id = ?', [award.id]);
      revoked.push({ day, missionId: award.mission_id, title: award.title, points: Number(award.points) });
      const dayLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
        timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
      });
      const refunded = items.some((item) => /refund|revers/i.test(String(item.status)));
      const beforeSignup = items.every((item) => item.reason === 'before_signup');
      await createNotification({
        connection: conn,
        gameRoomId,
        recipientRole: 'customer',
        recipientId: phone,
        title: 'Mission reward removed',
        message: `A deposit from ${dayLabel} ${beforeSignup ? 'was made before you joined this game room' : `was ${refunded ? 'refunded' : 'not completed'}`}, so "${award.title}" is no longer complete for that day. Its ${Number(award.points).toLocaleString('en-US')} points have been removed.`,
        type: 'warning',
        eventKey: `mission-revoked:${phone}:${award.mission_id}:${day}`,
        actionUrl: '/customer/missions',
      });
    }
  }
  return revoked;
}

// Records that the customer used the app during the current 5 AM to 5 AM day (once per day),
// then credits any login streak missions they have reached.
// Called when they sign in with their password and whenever they open the app while signed in.
// A login counts for the game room the player opened.
async function recordCustomerLogin(phone, gameRoomId) {
  if (!gameRoomId) throw new Error('recordCustomerLogin needs the game room.');
  const today = missionDayString();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      'INSERT IGNORE INTO customer_login_days (phone, activity_date, game_room_id) VALUES (?, ?, ?)',
      [phone, today, gameRoomId],
    );
    const activity = await getCustomerMissionActivity(conn, phone, gameRoomId, today);
    await awardCompletedMissions(conn, phone, gameRoomId, activity, { notify: true, only: 'login' });
    await conn.commit();
    return activity;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

// Opening the app while still signed in counts as a streak day, the same as signing in:
// customers stay signed in for days and would otherwise lose their streak.
async function refreshCustomerMissionAwards(phone, gameRoomId) {
  return recordCustomerLogin(phone, gameRoomId);
}

module.exports = {
  calculateLoginStreak,
  getMissionProgress,
  getCustomerMissionActivity,
  awardCompletedMissions,
  creditTransactionMissions,
  hasAppLogin,
  revokeTransactionMissions,
  recordCustomerLogin,
  refreshCustomerMissionAwards,
};
