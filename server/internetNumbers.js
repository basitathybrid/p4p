// Numbers from the internet (Google Voice, TextNow and the like): anyone can get several for free,
// and with each of them a new account and its free rewards (Damian, 2026-12-31). Twilio tells what
// kind a number is, for about a cent, so each number is asked about once and remembered.
//   - Signing up with one, or changing to one, is refused.
//   - Players who have one already keep their account: the room's master accounts get an alert and
//     decide on Sign Up Problems.
// When Twilio gives no answer nobody is held up: the job asks again, and an internet number then
// comes on the list.
const express = require('express');
const db = require('./db');
const twilioService = require('./services/twilioService');
const { requireSupervisorAuth } = require('./auth');
const { requireMaster } = require('./masterOnly');
const { requestRoomId } = require('./gameRooms');
const { writeAuditLog } = require('./auditLog');

const JOB_MINUTES = 10;
const REFUSED_TEXT = 'This is an internet phone number, such as Google Voice or TextNow. Please use the number of your mobile phone.';
// Twilio's word for a number without a device of its own. Home lines from the cable company
// ("fixedVoip") are fine.
const INTERNET = 'nonFixedVoip';

// A company's name in Twilio's records, in words people know.
function serviceName(carrier) {
  if (/google|grand ?central/i.test(carrier || '')) return 'Google Voice';
  if (/textnow|enflick/i.test(carrier || '')) return 'TextNow';
  return carrier ? `Internet number (${carrier})` : 'Internet number';
}

// { type, carrier }, asked once per number. Throws when Twilio gives no answer.
async function kindOf(phone) {
  const [[known]] = await db.query('SELECT line_type AS type, carrier FROM phone_kinds WHERE number = ?', [phone]);
  if (known) return known;
  const { type, carrier } = await twilioService.lookUpLineType(phone);
  const kind = { type: String(type || 'unknown').slice(0, 20), carrier: carrier ? String(carrier).slice(0, 120) : null };
  await db.query('INSERT INTO phone_kinds (number, line_type, carrier, checked_at_utc) VALUES (?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE number = number', [phone, kind.type, kind.carrier]);
  return kind;
}

// Whether a new number must be refused. Never throws, and no number in the log.
async function isInternetNumber(phone) {
  try {
    return (await kindOf(phone)).type === INTERNET;
  } catch (error) {
    if (error.code !== 'NOT_CONFIGURED') console.error('phone number look-up failed:', error.code || '', error.status || '');
    return false;
  }
}

// ---------- Players who have one already ----------

const MEMBER = "a.status IN ('approved', 'pending_review') AND a.left_at IS NULL";
const LISTED_SQL = `FROM applications a JOIN phone_kinds k ON k.number = a.phone AND k.line_type = '${INTERNET}'
  LEFT JOIN internet_numbers n ON n.phone = a.phone AND n.game_room_id = a.game_room_id
  WHERE ${MEMBER} AND a.game_room_id = ?`;

// Asks about the numbers not known yet. One that gets no answer waits for the next run; a few in a
// row mean that Twilio itself does not answer.
async function lookUpMembers() {
  const [rows] = await db.query(`SELECT DISTINCT a.phone FROM applications a LEFT JOIN phone_kinds k ON k.number = a.phone WHERE ${MEMBER} AND k.number IS NULL ORDER BY a.phone`);
  let failures = 0;
  for (const { phone } of rows) {
    try {
      await kindOf(phone);
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures >= 3 || error.code === 'NOT_CONFIGURED') throw error;
    }
  }
}

// One alert for everyone who is new on a room's list.
async function alertRooms() {
  const [rooms] = await db.query(
    `SELECT DISTINCT a.game_room_id AS roomId FROM applications a JOIN phone_kinds k ON k.number = a.phone AND k.line_type = '${INTERNET}'
     LEFT JOIN internet_numbers n ON n.phone = a.phone AND n.game_room_id = a.game_room_id
     WHERE ${MEMBER} AND n.phone IS NULL`,
  );
  for (const { roomId } of rooms) {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [saved] = await conn.query(
        `INSERT IGNORE INTO internet_numbers (game_room_id, phone, found_at_utc) SELECT a.game_room_id, a.phone, UTC_TIMESTAMP() ${LISTED_SQL} AND n.phone IS NULL`, [roomId]);
      const count = saved.affectedRows;
      if (count) {
        await conn.query(
          `INSERT INTO notifications (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
           SELECT 'supervisor', CAST(id AS CHAR), 'Internet phone numbers', ?, 'info', ?, '/supervisor/signup-problems#internet-numbers', ?, ?
           FROM supervisors WHERE is_active = 1 AND ((game_room_id = ? AND is_master = 1) OR is_platform_owner = 1)`,
          [`${count === 1 ? '1 player uses' : `${count} players use`} a number like Google Voice or TextNow. Nothing was changed: you decide who stays.`,
            `internet-numbers:${roomId}:${Date.now()}`, JSON.stringify({ kind: 'internet_numbers', actionLabel: 'See the players' }), roomId, roomId]);
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    } finally {
      conn.release();
    }
  }
}

let running = false;
async function runJob() {
  if (running) return;
  running = true;
  try {
    await lookUpMembers();
  } catch (error) {
    if (error.code !== 'NOT_CONFIGURED') console.error('phone number look-up failed:', error.code || '', error.status || '');
  }
  await alertRooms().catch((error) => console.error('internet number alert failed:', error.code || error.message));
  running = false;
}

function startJobs() {
  runJob();
  setInterval(runJob, JOB_MINUTES * 60 * 1000).unref();
}

// ---------- The list, for the master account ----------

const router = express.Router();
router.use(requireSupervisorAuth, requireMaster, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
const failed = (res, what, error) => {
  console.error(`${what} failed:`, error.code || error.message);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

router.get('/', async (req, res) => {
  try {
    const roomId = requestRoomId(req);
    const [rows] = await db.query(
      `SELECT a.phone, a.name, a.status, k.carrier, n.kept_by AS keptBy, n.kept_at_utc IS NOT NULL AS kept,
         DATE_FORMAT(COALESCE(a.signed_up_at_utc, a.submitted_at), '%Y-%m-%dT%H:%i:%sZ') AS joinedAt ${LISTED_SQL} ORDER BY a.signed_up_at_utc DESC, a.phone`, [roomId]);
    const { bonusStatus } = require('./bonusRules'); // loaded here: it needs the rewards, which need the players
    const players = [];
    for (const { carrier, kept, ...row } of rows) {
      const { loaded, tier } = await bonusStatus(db, row.phone, roomId);
      players.push({ ...row, service: serviceName(carrier), kept: Boolean(Number(kept)), loaded, tier });
    }
    return res.json({ success: true, players });
  } catch (error) {
    return failed(res, 'load internet numbers', error);
  }
});

router.put('/:phone', express.json({ limit: '1kb' }), async (req, res) => {
  const { kept } = req.body || {};
  if (typeof kept !== 'boolean') return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose keep or not.' });
  try {
    const roomId = requestRoomId(req);
    const [[found]] = await db.query(`SELECT a.phone ${LISTED_SQL} AND a.phone = ?`, [roomId, req.params.phone]);
    if (!found) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This player is no longer on the list.' });
    const by = kept ? String(req.user.name || req.user.username || 'Master').slice(0, 255) : null;
    await db.query(
      `INSERT INTO internet_numbers (game_room_id, phone, found_at_utc, kept_by, kept_at_utc) VALUES (?, ?, UTC_TIMESTAMP(), ?, ${kept ? 'UTC_TIMESTAMP()' : 'NULL'})
       ON DUPLICATE KEY UPDATE kept_by = VALUES(kept_by), kept_at_utc = VALUES(kept_at_utc)`, [roomId, found.phone, by]);
    await writeAuditLog(req.user, kept ? 'internet_number_allowed' : 'internet_number_undecided', 'customer', found.phone, {});
    return res.json({ success: true });
  } catch (error) {
    return failed(res, 'keep internet number', error);
  }
});

module.exports = { router, INTERNET, REFUSED_TEXT, isInternetNumber, runJob, serviceName, startJobs };
