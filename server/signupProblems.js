// Sign Up Problems, for a game room's supervisors: people who started to sign up and never typed
// the code, who were turned away, or who could not get back into their account. They can then be
// texted or called the same day. Unfinished sign-ups are read from signup_sessions; the rest is
// noted here, one row per phone and room. No passwords and no codes are ever kept.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { findRoomByCode, requestRoomId } = require('./gameRooms');

// Shorter than this and the person is probably still trying.
const WAIT_MINUTES = 15;
const KEEP_DAYS = 30;
const MAX_LISTED = 300;

const digits = (phone) => {
  const number = String(phone || '').replace(/\D/g, '');
  return number.length === 10 ? `1${number}` : number;
};

const quietly = (what, work) => work().catch((error) => console.error(`${what} failed:`, error.message));

// Neither of these is waited for, and a failure never touches the player's own answer.
function noteRefused({ phone, name, roomCode }, reason) {
  return quietly('note refused sign-up', async () => {
    const room = await findRoomByCode(roomCode);
    if (!room) return;
    await db.query(
      `INSERT INTO signup_problems (game_room_id, phone, name, refused_reason, refused_at, refused_times)
       VALUES (?, ?, ?, ?, NOW(), 1)
       ON DUPLICATE KEY UPDATE name = VALUES(name), refused_reason = VALUES(refused_reason), refused_at = NOW(), refused_times = refused_times + 1`,
      [room.id, digits(phone), String(name || '').trim().slice(0, 255), reason],
    );
  });
}

// Only for a number with an account: it shows in the room the player used last.
function noteResetTrouble(phone, reason) {
  return quietly('note password trouble', () => db.query(
    `INSERT INTO signup_problems (game_room_id, phone, reset_reason, reset_at, reset_times)
     SELECT a.game_room_id, a.phone, ?, NOW(), 1
     FROM customers c JOIN applications a ON a.phone = c.phone AND a.left_at IS NULL
     WHERE c.phone = ? AND a.status <> 'rejected'
     ORDER BY a.game_room_id = c.last_game_room_id DESC, a.submitted_at LIMIT 1
     ON DUPLICATE KEY UPDATE reset_reason = VALUES(reset_reason), reset_at = NOW(), reset_times = reset_times + 1`,
    [reason, digits(phone)],
  ));
}

// They signed in, finished signing up or have a new password: nothing left to help with.
function solved(phone) {
  return quietly('clear sign-up problem', () => db.query('DELETE FROM signup_problems WHERE phone = ?', [digits(phone)]));
}

const forget = () => quietly('clean up sign-up problems', () => db.query(
  `DELETE p FROM signup_problems p LEFT JOIN signup_sessions s ON s.phone = p.phone AND s.game_room_id = p.game_room_id
   WHERE s.phone IS NULL AND GREATEST(COALESCE(p.refused_at, '1970-01-02'), COALESCE(p.reset_at, '1970-01-02'), COALESCE(p.contacted_at, '1970-01-02')) < NOW() - INTERVAL ${KEEP_DAYS} DAY`,
));

function startProblemCleanup() {
  forget();
  setInterval(forget, 24 * 60 * 60 * 1000).unref();
}

// Seconds ago instead of the stored times: those are in the database's own time zone.
const PEOPLE = `
  SELECT x.phone, COALESCE(s.name, NULLIF(p.name, ''), a.name, '') AS name,
    TIMESTAMPDIFF(SECOND, s.otp_created_at, NOW()) AS unfinished_ago,
    s.locked_until IS NOT NULL AND s.locked_until > NOW() AS is_locked,
    p.refused_reason, p.refused_times, TIMESTAMPDIFF(SECOND, p.refused_at, NOW()) AS refused_ago,
    p.reset_reason, p.reset_times, TIMESTAMPDIFF(SECOND, p.reset_at, NOW()) AS reset_ago,
    p.contacted_by, TIMESTAMPDIFF(SECOND, p.contacted_at, NOW()) AS contacted_ago
  FROM (SELECT phone FROM signup_sessions WHERE game_room_id = ? UNION SELECT phone FROM signup_problems WHERE game_room_id = ?) x
  LEFT JOIN signup_sessions s ON s.phone = x.phone AND s.game_room_id = ?
  LEFT JOIN signup_problems p ON p.phone = x.phone AND p.game_room_id = ?
  LEFT JOIN applications a ON a.phone = x.phone AND a.game_room_id = ?`;

const number = (value) => (value == null ? null : Number(value));

// One person: what happened, newest first, and whether staff have contacted them since.
function readPerson(row) {
  const events = [
    row.unfinished_ago != null && { kind: 'unfinished', reason: Number(row.is_locked) ? 'locked' : 'no_code', ago: number(row.unfinished_ago) },
    row.refused_ago != null && { kind: 'refused', reason: row.refused_reason, times: number(row.refused_times), ago: number(row.refused_ago) },
    row.reset_ago != null && { kind: 'reset', reason: row.reset_reason, times: number(row.reset_times), ago: number(row.reset_ago) },
  ].filter(Boolean).sort((a, b) => a.ago - b.ago);
  if (!events.length || events[0].ago < WAIT_MINUTES * 60) return null;
  const contactedAgo = number(row.contacted_ago);
  const contacted = contactedAgo != null && contactedAgo <= events[0].ago;
  const at = (ago) => new Date(Date.now() - ago * 1000).toISOString();
  return {
    phone: row.phone,
    name: row.name,
    lastAt: at(events[0].ago),
    events: events.map(({ ago, ...event }) => ({ ...event, at: at(ago) })),
    contacted,
    ...(contacted && { contactedAt: at(contactedAgo), contactedBy: row.contacted_by || '' }),
  };
}

async function listPeople(roomId) {
  const [rows] = await db.query(PEOPLE, [roomId, roomId, roomId, roomId, roomId]);
  return rows.map(readPerson).filter(Boolean).sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
}

const router = express.Router();
router.use(requireSupervisorAuth);

const failed = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

router.get('/', async (req, res) => {
  try {
    const roomId = requestRoomId(req);
    const [people, [[room]]] = await Promise.all([listPeople(roomId), db.query('SELECT name, room_code FROM game_rooms WHERE id = ?', [roomId])]);
    const waiting = people.filter((person) => !person.contacted);
    const contacted = people.filter((person) => person.contacted);
    return res.json({
      success: true,
      room: { name: room?.name || '', roomCode: room?.room_code || '' },
      counts: { waiting: waiting.length, contacted: contacted.length },
      people: [...waiting.slice(0, MAX_LISTED), ...contacted.slice(0, MAX_LISTED)],
    });
  } catch (error) {
    return failed(res, 'load sign-up problems', error);
  }
});

// For the number on the menu.
router.get('/summary', async (req, res) => {
  try {
    const people = await listPeople(requestRoomId(req));
    return res.json({ success: true, waiting: people.filter((person) => !person.contacted).length });
  } catch (error) {
    return failed(res, 'load sign-up problem summary', error);
  }
});

router.post('/contacted', express.json(), async (req, res) => {
  try {
    const roomId = requestRoomId(req);
    const phone = digits(req.body?.phone);
    // Only someone who is on this room's own list.
    if (!(await listPeople(roomId)).some((person) => person.phone === phone)) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This person is no longer on the list. The problem may be solved.' });
    }
    if (req.body.contacted === false) {
      await db.query('UPDATE signup_problems SET contacted_at = NULL, contacted_by = NULL WHERE game_room_id = ? AND phone = ?', [roomId, phone]);
    } else {
      await db.query(
        `INSERT INTO signup_problems (game_room_id, phone, contacted_at, contacted_by) VALUES (?, ?, NOW(), ?)
         ON DUPLICATE KEY UPDATE contacted_at = NOW(), contacted_by = VALUES(contacted_by)`,
        [roomId, phone, String(req.user.name || '').slice(0, 255)],
      );
    }
    return res.json({ success: true });
  } catch (error) {
    return failed(res, 'mark sign-up problem', error);
  }
});

module.exports = { router, noteRefused, noteResetTrouble, solved, startProblemCleanup, readPerson, WAIT_MINUTES };
