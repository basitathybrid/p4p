// What waits for a supervisor has to be done within 10 minutes (Damian, 2027-01-02: "Add supervisor strikes for time
// limits on game request, va manager request, member approval request, chat fwd request. All should happen consistently
// under 10 minutes"). These are the claims and game account requests, the players to approve, and the chats a VA sent
// on to a manager, which are done when the report is sent. The same rules as the VAs' strikes (chatStrikes.js): whoever
// works in that game room and had Play4Perks open all that time gets the strike, one per request; with nobody there it is
// kept as "nobody online". Grandmasters get none, and only they see, remove and put back these strikes.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { isPlatformOwner, requirePlatformOwner } = require('./roomFeatures');
const requestHours = require('./requestHours');

const LIMIT_SECONDS = 10 * 60;
// A few seconds before the page shows its countdown, so it never comes late.
const WARN_SECONDS = 7 * 60 - 35;
// Older waits are left alone: after a stop of the server nobody gets a strike for something long ago.
const LATEST_SECONDS = 20 * 60;
const CHECK_MS = 15 * 1000;
// An open page asks every 30 seconds, and every minute behind other windows. A phone that is locked stops asking.
const AWAY_MS = 150 * 1000;
// After a start every open page has to ask again first; a wait from before the start gives no strike.
const START_MS = 90 * 1000;
const NOBODY = 0;
const PAGE = 50;
const RANGES = { 1: 1, 7: 7, 30: 30 };
const KINDS = ['credit', 'account', 'signup', 'help'];

// ---------- Who has Play4Perks open ----------
function makeOnline(startedAt = Date.now()) {
  const people = new Map();
  return {
    startedAt,
    seen(id, now = Date.now()) {
      const person = people.get(Number(id));
      if (person && now - person.last <= AWAY_MS) person.last = now;
      else people.set(Number(id), { since: now - startedAt < START_MS ? startedAt : now, last: now });
    },
    // Was this person there from `from` until now?
    there(id, from, now = Date.now()) {
      const person = people.get(Number(id));
      return Boolean(person) && person.since <= from && now - person.last <= AWAY_MS;
    },
  };
}
const online = makeOnline();

// ---------- What is waiting ----------
// A player who waits for approval has no number of their own, so the strike keeps a mark of who it is, not the phone number.
const PLAYER_MARK = (alias) => `LEFT(SHA2(${alias}.phone, 256), 32)`;
const SOURCES = {
  credit: "SELECT 'credit' AS kind, CAST(r.id AS CHAR) AS ref, r.game_room_id AS roomId, r.created_at AS askedAt FROM game_credit_requests r WHERE r.status = 'pending'",
  account: "SELECT 'account', CAST(r.id AS CHAR), r.game_room_id, r.created_at FROM game_account_requests r WHERE r.status = 'pending'",
  signup: `SELECT 'signup', CONCAT(${PLAYER_MARK('a')}, ':', DATE_FORMAT(a.submitted_at, '%y%m%d%H%i%s')), a.game_room_id, a.submitted_at FROM applications a WHERE a.status = 'pending_review' AND a.left_at IS NULL`,
  help: "SELECT 'help', CAST(h.id AS CHAR), h.game_room_id, h.created_at FROM chat_help_requests h WHERE h.status = 'open'",
};

// Everything that has been waiting between these two ages, the longest first.
async function waitingBetween(from, to) {
  const [rows] = await db.query(
    `SELECT w.kind, w.ref, w.roomId, room.name AS room, w.askedAt, TIMESTAMPDIFF(SECOND, w.askedAt, NOW()) AS seconds
     FROM (${Object.values(SOURCES).join(' UNION ALL ')}) w JOIN game_rooms room ON room.id = w.roomId AND room.is_active = 1
     WHERE w.askedAt <= DATE_SUB(NOW(), INTERVAL ? SECOND) AND w.askedAt > DATE_SUB(NOW(), INTERVAL ? SECOND) ORDER BY w.askedAt LIMIT 300`,
    [from, to],
  );
  // In the weekend nights the game room is away, and players are told so.
  const away = new Map();
  for (const { kind, roomId } of rows) {
    if (!['credit', 'account'].includes(kind) || away.has(roomId)) continue;
    const closed = await requestHours.ofRoom(roomId);
    away.set(roomId, Boolean(closed) && Date.parse(closed.from) <= requestHours.now().getTime());
  }
  return rows.filter((row) => !(['credit', 'account'].includes(row.kind) && away.get(row.roomId)))
    .map((row) => ({ ...row, roomId: Number(row.roomId), seconds: Number(row.seconds) }));
}

// The supervisors who get strikes, with the game rooms they work in: their own and the ones they were assigned.
async function team(id = null) {
  const one = id === null ? '' : ' AND s.id = ?';
  const [rows] = await db.query(
    `SELECT s.id, COALESCE(NULLIF(s.full_name, ''), s.username) AS name, s.game_room_id AS ownRoom, GROUP_CONCAT(helps.game_room_id) AS others
     FROM supervisors s LEFT JOIN supervisor_rooms helps ON helps.supervisor_id = s.id
     WHERE s.is_active = 1 AND s.is_platform_owner = 0${one} GROUP BY s.id, s.full_name, s.username, s.game_room_id`,
    id === null ? [] : [id],
  );
  return rows.map((row) => ({ id: Number(row.id), name: row.name, ownRoom: Number(row.ownRoom), rooms: [row.ownRoom, ...String(row.others || '').split(',').filter(Boolean)].map(Number) }));
}

// ---------- The check ----------
async function giveSupervisorStrikes({ there = online, now = Date.now() } = {}) {
  const waits = await waitingBetween(LIMIT_SECONDS, LATEST_SECONDS);
  if (!waits.length) return 0;
  const [done] = await db.query('SELECT kind, ref FROM supervisor_strikes WHERE created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)');
  const told = new Set(done.map((row) => `${row.kind} ${row.ref}`));
  const people = await team();
  let given = 0;
  for (const wait of waits) {
    const askedAt = now - wait.seconds * 1000;
    if (askedAt < there.startedAt || told.has(`${wait.kind} ${wait.ref}`)) continue;
    const here = people.filter((person) => person.rooms.includes(wait.roomId) && there.there(person.id, askedAt, now));
    const rows = here.length ? here : [{ id: NOBODY, name: '' }];
    // One per request and person, whatever happens twice.
    const [saved] = await db.query(
      'INSERT IGNORE INTO supervisor_strikes (kind, ref, game_room_id, supervisor_id, staff_name, asked_at) VALUES ?',
      [rows.map((person) => [wait.kind, wait.ref, wait.roomId, person.id, person.name, wait.askedAt])],
    );
    if (here.length) given += saved.affectedRows;
  }
  return given;
}

function startSupervisorStrikes() {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await giveSupervisorStrikes();
    } catch (error) {
      console.error('supervisor strikes failed:', error);
    } finally {
      running = false;
    }
  }, CHECK_MS).unref();
}

// ---------- What a grandmaster reads ----------
// Every request that was finished, with how long it had waited, from the day these strikes began.
const FINISHED = `SELECT 'credit' AS kind, r.game_room_id AS roomId, r.created_at AS askedAt, r.processed_at AS doneAt FROM game_credit_requests r WHERE r.status IN ('completed', 'rejected')
  UNION ALL SELECT 'account', r.game_room_id, r.created_at, r.processed_at FROM game_account_requests r WHERE r.status NOT IN ('pending', 'cancelled')
  UNION ALL SELECT 'signup', a.game_room_id, a.submitted_at, a.reviewed_at FROM applications a WHERE a.status IN ('approved', 'rejected')
  UNION ALL SELECT 'help', h.game_room_id, h.created_at, h.finished_at FROM chat_help_requests h WHERE h.status = 'done'`;

const problem = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const router = express.Router();
router.use(requireSupervisorAuth, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

// Asked by every supervisor's open page: it tells that they are there, and what is about to become a strike.
router.get('/waiting', async (req, res) => {
  try {
    if (await isPlatformOwner(req.user.id)) return res.json({ success: true, limit: LIMIT_SECONDS, waiting: [] });
    const [person] = await team(Number(req.user.id));
    if (!person) return problem(res, 403, 'FORBIDDEN', 'Access denied.');
    online.seen(person.id);
    const waits = (await waitingBetween(WARN_SECONDS, LIMIT_SECONDS)).filter((wait) => person.rooms.includes(wait.roomId));
    return res.json({ success: true, limit: LIMIT_SECONDS, waiting: waits.map(({ kind, ref, seconds, room }) => ({ kind, seconds, room: person.rooms.length > 1 ? room : '', helpId: kind === 'help' ? Number(ref) : null })) });
  } catch (error) {
    console.error('load waiting requests failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to load what is waiting.');
  }
});

router.get('/', requirePlatformOwner, async (req, res) => {
  const days = RANGES[req.query.days] || 7;
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
  const person = Number(req.query.person) || null;
  const only = Number(req.query.only) || null;
  try {
    const [rooms] = await db.query('SELECT id, name FROM game_rooms WHERE is_active = 1 ORDER BY id');
    const ids = rooms.map((room) => Number(room.id)).filter((id) => !only || id === only);
    if (!ids.length) return problem(res, 404, 'NOT_FOUND', 'This game room was not found.');
    const period = 's.game_room_id IN (?) AND s.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)';
    const [people, [struck], [[alone]], [finished], [list]] = await Promise.all([
      team(),
      db.query(`SELECT s.supervisor_id AS id, MAX(s.staff_name) AS name, s.kind, COUNT(*) AS strikes FROM supervisor_strikes s WHERE ${period} AND s.supervisor_id <> ${NOBODY} AND s.removed_at IS NULL GROUP BY s.supervisor_id, s.kind`, [ids, days]),
      db.query(`SELECT COUNT(*) AS total FROM supervisor_strikes s WHERE ${period} AND s.supervisor_id = ${NOBODY}`, [ids, days]),
      db.query(
        `SELECT kind, COUNT(*) AS total, AVG(seconds) AS average, SUM(seconds < ${LIMIT_SECONDS}) AS onTime FROM (
           SELECT f.kind, GREATEST(0, TIMESTAMPDIFF(SECOND, f.askedAt, f.doneAt)) AS seconds FROM (${FINISHED}) f
           WHERE f.roomId IN (?) AND f.askedAt >= DATE_SUB(NOW(), INTERVAL ? DAY) AND f.doneAt IS NOT NULL
             AND f.askedAt >= (SELECT applied_at FROM schema_migrations WHERE id = '114_supervisor_strikes')) measured GROUP BY kind`,
        [ids, days],
      ),
      db.query(
        `SELECT s.id, s.kind, s.supervisor_id AS staffId, s.staff_name AS staff, room.name AS room, UNIX_TIMESTAMP(s.asked_at) AS askedAt, s.removed_by AS removedBy,
           COALESCE(player.name, credited.name, asked.name, h.player_name) AS player, h.asked_by_name AS askedBy,
           TIMESTAMPDIFF(SECOND, s.asked_at, COALESCE(c.processed_at, g.processed_at, IF(player.status IN ('approved', 'rejected'), player.reviewed_at, NULL), h.finished_at)) AS waited
         FROM supervisor_strikes s JOIN game_rooms room ON room.id = s.game_room_id
         LEFT JOIN game_credit_requests c ON s.kind = 'credit' AND c.id = CAST(s.ref AS UNSIGNED)
         LEFT JOIN applications credited ON credited.phone = c.customer_phone AND credited.game_room_id = c.game_room_id
         LEFT JOIN game_account_requests g ON s.kind = 'account' AND g.id = CAST(s.ref AS UNSIGNED)
         LEFT JOIN applications asked ON asked.phone = g.customer_phone AND asked.game_room_id = g.game_room_id
         LEFT JOIN chat_help_requests h ON s.kind = 'help' AND h.id = CAST(s.ref AS UNSIGNED)
         LEFT JOIN applications player ON s.kind = 'signup' AND player.game_room_id = s.game_room_id AND player.submitted_at = s.asked_at AND ${PLAYER_MARK('player')} = LEFT(s.ref, 32)
         WHERE ${period} AND s.id < ?${person ? ' AND s.supervisor_id = ?' : ''} ORDER BY s.id DESC LIMIT ${PAGE + 1}`,
        [ids, days, before, ...(person ? [person] : [])],
      ),
    ]);
    const counts = new Map();
    for (const row of struck) {
      const own = counts.get(Number(row.id)) || { name: row.name, kinds: {} };
      own.kinds[row.kind] = Number(row.strikes);
      counts.set(Number(row.id), own);
    }
    const line = (id, name) => { const kinds = counts.get(id)?.kinds || {}; return { id, name, kinds, strikes: Object.values(kinds).reduce((sum, number) => sum + number, 0) }; };
    const shown = people.filter((row) => row.rooms.some((id) => ids.includes(id)));
    const known = new Set(shown.map((row) => row.id));
    const measured = new Map(finished.map((row) => [row.kind, row]));
    return res.json({
      success: true, days, minutes: LIMIT_SECONDS / 60, rooms: rooms.map((room) => ({ id: Number(room.id), name: room.name })), nobodyOnline: Number(alone.total), hasMore: list.length > PAGE,
      team: [...shown.map((row) => line(row.id, row.name)), ...[...counts].filter(([id]) => !known.has(id)).map(([id, row]) => line(id, row.name))].sort((a, b) => b.strikes - a.strikes || a.name.localeCompare(b.name)),
      kinds: KINDS.map((kind) => {
        const row = measured.get(kind);
        const total = Number(row?.total || 0);
        return { kind, total, averageSeconds: total ? Math.round(Number(row.average)) : null, onTimePercent: total ? Math.round((Number(row.onTime) / total) * 100) : null };
      }),
      strikes: list.slice(0, PAGE).map(({ staffId, askedAt, waited, ...row }) => ({ ...row, id: Number(row.id), nobody: Number(staffId) === NOBODY, askedAt: Number(askedAt) * 1000, waitedSeconds: waited == null ? null : Math.max(0, Number(waited)) })),
    });
  } catch (error) {
    console.error('load supervisor strikes failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to load the strikes.');
  }
});

for (const [verb, back] of [['post', false], ['delete', true]]) {
  router[verb]('/:id', requirePlatformOwner, async (req, res) => {
    try {
      const [[strike]] = await db.query(`SELECT id, staff_name, kind FROM supervisor_strikes WHERE id = ? AND supervisor_id <> ${NOBODY}`, [Number(req.params.id) || 0]);
      if (!strike) return problem(res, 404, 'NOT_FOUND', 'This strike was not found.');
      const [done] = await db.query(
        back ? 'UPDATE supervisor_strikes SET removed_at = NOW(), removed_by = ? WHERE id = ? AND removed_at IS NULL' : 'UPDATE supervisor_strikes SET removed_at = NULL, removed_by = NULL WHERE id = ? AND removed_at IS NOT NULL',
        back ? [String(req.user.name || req.user.username || 'Staff').slice(0, 255), strike.id] : [strike.id],
      );
      if (done.affectedRows) await writeAuditLog(req.user, back ? 'supervisor_strike_removed' : 'supervisor_strike_restored', 'supervisor_strike', strike.id, { staff: strike.staff_name, kind: strike.kind });
      return res.json({ success: true });
    } catch (error) {
      console.error('change supervisor strike failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Unable to change this strike.');
    }
  });
}

module.exports = { router, startSupervisorStrikes, giveSupervisorStrikes, makeOnline, online, LIMIT_SECONDS, AWAY_MS, START_MS };
