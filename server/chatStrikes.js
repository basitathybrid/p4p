// A player's message has to be answered within 5 minutes (Damian, 2027-01-01: "if a message goes unanswered for
// 5 minutes on VA side it sends a strike"). The clock starts with the first message after the last staff answer
// and any staff answer stops it. A player who writes again after 15 quiet minutes starts a new wait: the last
// "Thank you" of a chat, which nobody answers, must not hide a new question. Only basic users (the VAs) who had the messenger open all that time get the
// strike (the owner, 2027-01-01: "VAs who are online"); with nobody there it is kept as "nobody online". A chat
// that was sent on to a manager is the manager's. Only the room's master and the grandmasters see any of this.
const db = require('./db');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { featureOnSql, isOwnerRequest } = require('./roomFeatures');

const LIMIT_SECONDS = 5 * 60;
// Older waits are left alone: after a stop of the server nobody gets a strike for something long ago.
const LATEST_SECONDS = 15 * 60;
// Messages closer together than this are one wait.
const QUIET_MINUTES = 15;
const CHECK_MS = 15 * 1000;
// Closing the messenger in the last minute does not help, and a page that reconnects stays online.
const AWAY_MS = 60 * 1000;
// After a start every open messenger has to connect again first; a wait from before the start gives no strike.
const START_MS = 30 * 1000;
const NOBODY = 0;
const PAGE = 50;
const RANGES = { 1: 1, 7: 7, 30: 30 };

const STAFF = "('supervisor', 'basic')";
const requireMaster = (req, res, next) => require('./masterOnly').requireMaster(req, res, next);

// ---------- Who has the messenger open ----------
function makePresence(startedAt = Date.now()) {
  const people = new Map();
  return {
    startedAt,
    // Returns what to call when the connection closes.
    enter({ id, roomId, name }, now = Date.now()) {
      const key = Number(id);
      const before = people.get(key);
      const still = before && (before.open > 0 || now - before.leftAt <= AWAY_MS);
      const person = still ? before : { open: 0, leftAt: 0, since: now - startedAt < START_MS ? startedAt : now };
      Object.assign(person, { id: key, roomId: Number(roomId), name: String(name || 'Staff').slice(0, 255), open: person.open + 1 });
      people.set(key, person);
      let gone = false;
      return (at = Date.now()) => {
        if (gone) return;
        gone = true;
        person.open -= 1;
        if (person.open === 0) person.leftAt = at;
      };
    },
    // Everyone of the room who has been there since `since`.
    there(roomId, since, now = Date.now()) {
      for (const [key, person] of people) if (person.open === 0 && now - person.leftAt > AWAY_MS) people.delete(key);
      return [...people.values()].filter((person) => person.roomId === Number(roomId) && person.since <= since);
    },
  };
}
const presence = makePresence();

// ---------- The check ----------
const sameChat = (alias) => `${alias}.customer_phone = m.customer_phone AND ${alias}.game_room_id = m.game_room_id`;

async function giveStrikes({ online = presence, now = Date.now() } = {}) {
  const [waits] = await db.query(
    `SELECT m.id, m.game_room_id AS roomId, TIMESTAMPDIFF(SECOND, m.created_at, NOW()) AS seconds
     FROM support_messages m
     JOIN applications a ON a.phone = m.customer_phone AND a.game_room_id = m.game_room_id AND a.status IN ('approved', 'pending_review')
     WHERE m.sender_role = 'customer' AND m.created_at <= DATE_SUB(NOW(), INTERVAL ${LIMIT_SECONDS} SECOND) AND m.created_at >= DATE_SUB(NOW(), INTERVAL ${LATEST_SECONDS} SECOND)
       AND NOT EXISTS (SELECT 1 FROM support_messages answer WHERE ${sameChat('answer')} AND answer.id > m.id AND answer.sender_role IN ${STAFF})
       AND COALESCE((SELECT earlier.sender_role = 'customer' AND earlier.created_at > DATE_SUB(m.created_at, INTERVAL ${QUIET_MINUTES} MINUTE)
         FROM support_messages earlier WHERE ${sameChat('earlier')} AND earlier.id < m.id ORDER BY earlier.id DESC LIMIT 1), 0) = 0
       AND NOT EXISTS (SELECT 1 FROM chat_help_requests help WHERE ${sameChat('help')} AND (help.status = 'open' OR help.finished_at >= m.created_at))
       AND NOT EXISTS (SELECT 1 FROM chat_strikes strike WHERE strike.message_id = m.id)
       AND ${featureOnSql('m.game_room_id', 'support_chat')}
     ORDER BY m.id LIMIT 200`,
  );
  let given = 0;
  for (const wait of waits) {
    const askedAt = now - Number(wait.seconds) * 1000;
    if (askedAt < online.startedAt) continue;
    const here = online.there(wait.roomId, askedAt, now);
    const rows = here.length ? here : [{ id: NOBODY, name: '' }];
    // One per message and person, whatever happens twice.
    const [saved] = await db.query(
      'INSERT IGNORE INTO chat_strikes (message_id, game_room_id, basic_user_id, staff_name) VALUES ?',
      [rows.map((person) => [wait.id, wait.roomId, person.id, person.name])],
    );
    if (here.length) given += saved.affectedRows;
  }
  return given;
}

function startChatStrikes() {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await giveStrikes();
    } catch (error) {
      console.error('chat strikes failed:', error);
    } finally {
      running = false;
    }
  }, CHECK_MS);
  timer.unref();
}

// ---------- What the master reads ----------
// Every answer of the staff that ended a wait, with how long the player had waited. Measured from the day the
// strikes began, and without the waits when nobody was online: nobody could have answered those.
const ANSWERS_SQL = `SELECT answered.game_room_id, answered.staff_id, TIMESTAMPDIFF(SECOND, answered.asked_at, answered.answered_at) AS seconds
  FROM (
    SELECT game_room_id, customer_phone, turn, MAX(CASE WHEN starts THEN id END) AS first_id, MAX(CASE WHEN starts THEN created_at END) AS asked_at,
      MAX(CASE WHEN staff = 1 THEN created_at END) AS answered_at, MAX(CASE WHEN staff = 1 THEN sender_role END) AS staff_role, MAX(CASE WHEN staff = 1 THEN sender_staff_id END) AS staff_id
    FROM (
      SELECT id, game_room_id, customer_phone, sender_role, sender_staff_id, created_at, sender_role IN ${STAFF} AS staff,
        sender_role NOT IN ${STAFF} AND (COALESCE(LAG(sender_role) OVER chat, 'supervisor') IN ${STAFF} OR LAG(created_at) OVER chat <= DATE_SUB(created_at, INTERVAL ${QUIET_MINUTES} MINUTE)) AS starts,
        COALESCE(SUM(sender_role IN ${STAFF}) OVER (PARTITION BY game_room_id, customer_phone ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS turn
      FROM support_messages
      WHERE customer_phone IS NOT NULL AND game_room_id IN (?) AND created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
        AND created_at >= (SELECT applied_at FROM schema_migrations WHERE id = '108_chat_strikes')
      WINDOW chat AS (PARTITION BY game_room_id, customer_phone ORDER BY id)
    ) said GROUP BY game_room_id, customer_phone, turn
  ) answered
  WHERE answered.asked_at IS NOT NULL AND answered.staff_role = 'basic' AND answered.staff_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM chat_strikes alone WHERE alone.message_id = answered.first_id AND alone.basic_user_id = ${NOBODY})`;

const problem = (res, status, code, message) => res.status(status).json({ success: false, code, message });

function addChatStrikes(router) {
  // Their own room; a grandmaster every room, or the one they choose.
  async function roomsOf(req) {
    const owner = await isOwnerRequest(req);
    const own = requestRoomId(req);
    const [rooms] = owner ? await db.query(`SELECT id, name FROM game_rooms room WHERE is_active = 1 AND ${featureOnSql('room.id', 'support_chat')} ORDER BY id`) : [[{ id: own, name: '' }]];
    const chosen = Number(req.query.only) || null;
    const ids = rooms.map((room) => Number(room.id));
    return { owner, rooms: owner ? rooms.map((room) => ({ id: Number(room.id), name: room.name })) : [], ids: chosen ? ids.filter((id) => id === chosen) : ids };
  }

  router.get('/strikes', requireMaster, async (req, res) => {
    const days = RANGES[req.query.days] || 7;
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const person = Number(req.query.person) || null;
    try {
      const { owner, rooms, ids } = await roomsOf(req);
      if (!ids.length) return problem(res, 403, 'OTHER_ROOM', 'You can only open your own game room.');
      const period = 'strike.game_room_id IN (?) AND strike.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)';
      const [[people], [answers], [struck], [[alone]], [list]] = await Promise.all([
        db.query('SELECT b.id, b.full_name AS fullName, b.username, b.game_room_id AS roomId, room.name AS room, b.is_active AS isActive FROM basic_users b JOIN game_rooms room ON room.id = b.game_room_id WHERE b.game_room_id IN (?)', [ids]),
        db.query(`SELECT staff_id AS id, COUNT(*) AS answers, AVG(seconds) AS average, SUM(seconds < ${LIMIT_SECONDS}) AS onTime FROM (${ANSWERS_SQL}) every_answer GROUP BY staff_id`, [ids, days]),
        db.query(`SELECT strike.basic_user_id AS id, MAX(strike.staff_name) AS name, MAX(room.name) AS room, COUNT(*) AS strikes FROM chat_strikes strike JOIN game_rooms room ON room.id = strike.game_room_id WHERE ${period} AND strike.basic_user_id <> ${NOBODY} AND strike.removed_at IS NULL GROUP BY strike.basic_user_id`, [ids, days]),
        db.query(`SELECT COUNT(*) AS total FROM chat_strikes strike WHERE ${period} AND strike.basic_user_id = ${NOBODY}`, [ids, days]),
        db.query(
          `SELECT strike.id, strike.staff_name AS staff, strike.basic_user_id AS staffId, strike.game_room_id AS roomId, room.name AS room, a.name AS player, UNIX_TIMESTAMP(COALESCE(m.created_at, strike.created_at)) AS askedAt, strike.removed_by AS removedBy,
             LEFT(m.body, 140) AS body, m.attachment_type AS fileType,
             (SELECT TIMESTAMPDIFF(SECOND, m.created_at, MIN(answer.created_at)) FROM support_messages answer WHERE ${sameChat('answer')} AND answer.id > m.id AND answer.sender_role IN ${STAFF}) AS waited
           FROM chat_strikes strike JOIN game_rooms room ON room.id = strike.game_room_id
           LEFT JOIN support_messages m ON m.id = strike.message_id
           LEFT JOIN applications a ON a.phone = m.customer_phone AND a.game_room_id = m.game_room_id
           WHERE ${period} AND strike.id < ?${person ? ' AND strike.basic_user_id = ?' : ''} ORDER BY strike.id DESC LIMIT ${PAGE + 1}`,
          [ids, days, before, ...(person ? [person] : [])],
        ),
      ]);
      const answerOf = new Map(answers.map((row) => [Number(row.id), row]));
      const strikesOf = new Map(struck.map((row) => [Number(row.id), row]));
      const known = new Set(people.map((row) => Number(row.id)));
      const line = (id, name, room) => {
        const own = answerOf.get(id);
        const total = Number(own?.answers || 0);
        return { id, name, room, strikes: Number(strikesOf.get(id)?.strikes || 0), answers: total, averageSeconds: total ? Math.round(Number(own.average)) : null, onTimePercent: total ? Math.round((Number(own.onTime) / total) * 100) : null };
      };
      const team = [
        ...people.filter((row) => Number(row.isActive) || strikesOf.has(Number(row.id)) || answerOf.has(Number(row.id))).map((row) => line(Number(row.id), row.fullName || row.username, row.room)),
        // Somebody whose account was deleted since.
        ...struck.filter((row) => !known.has(Number(row.id))).map((row) => line(Number(row.id), row.name, row.room)),
      ].sort((a, b) => b.strikes - a.strikes || b.answers - a.answers || a.name.localeCompare(b.name));
      return res.json({
        success: true, owner, rooms, days, minutes: LIMIT_SECONDS / 60, team, nobodyOnline: Number(alone.total), hasMore: list.length > PAGE,
        strikes: list.slice(0, PAGE).map(({ staffId, roomId, askedAt, waited, ...row }) => ({
          ...row, id: Number(row.id), nobody: Number(staffId) === NOBODY, roomId: Number(roomId), askedAt: Number(askedAt) * 1000, waitedSeconds: waited == null ? null : Math.max(0, Number(waited)),
        })),
      });
    } catch (error) {
      console.error('load chat strikes failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Unable to load the strikes.');
    }
  });

  // A strike for a "thank you" that needed no answer can be taken back, or put back again.
  for (const [verb, back] of [['post', false], ['delete', true]]) {
    router[verb]('/strikes/:id', requireMaster, async (req, res) => {
      try {
        const { ids } = await roomsOf(req);
        const [[strike]] = ids.length ? await db.query(`SELECT id, staff_name, game_room_id FROM chat_strikes WHERE id = ? AND game_room_id IN (?) AND basic_user_id <> ${NOBODY}`, [Number(req.params.id) || 0, ids]) : [[]];
        if (!strike) return problem(res, 404, 'NOT_FOUND', 'This strike was not found.');
        const [done] = await db.query(
          back ? 'UPDATE chat_strikes SET removed_at = NOW(), removed_by = ? WHERE id = ? AND removed_at IS NULL' : 'UPDATE chat_strikes SET removed_at = NULL, removed_by = NULL WHERE id = ? AND removed_at IS NOT NULL',
          back ? [String(req.user.name || req.user.username || 'Staff').slice(0, 255), strike.id] : [strike.id],
        );
        if (done.affectedRows) await writeAuditLog(req.user, back ? 'chat_strike_removed' : 'chat_strike_restored', 'chat_strike', strike.id, { staff: strike.staff_name });
        return res.json({ success: true });
      } catch (error) {
        console.error('change chat strike failed:', error);
        return problem(res, 500, 'SERVER_ERROR', 'Unable to change this strike.');
      }
    });
  }
}

module.exports = { QUIET_MINUTES, addChatStrikes, startChatStrikes, giveStrikes, makePresence, presence, LIMIT_SECONDS, START_MS, AWAY_MS };
