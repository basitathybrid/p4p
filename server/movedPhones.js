// Players who changed their phone number (phoneChange.js). For KEEP_DAYS after the change the old
// number still belongs to them: PayFe may send a deposit under it a little later, and nobody else
// can sign up with it. After that it is free; phone companies keep a number at least 45 days.
const db = require('./db');

const KEEP_DAYS = 30;

const utcMs = (value) => Date.parse(`${String(value).replace(' ', 'T').slice(0, 19)}Z`);

// Pure: the number a deposit made at `at` (UTC) belongs to now. Changes are in the order they were
// made; only later ones are followed, so going back to an old number does not go round in circles.
// A deposit made after somebody signed up with its number is theirs, whatever was changed, left or
// deleted before (`backSince`: when the old number joined the room again). And it never goes to an
// account that is gone (`there` = 0). Both happened together on live on 2026-12-31.
function currentPhone(changes, phone, at) {
  let now = String(phone);
  let there = true;
  const back = changes.find((change) => change.oldPhone === now && change.backSince);
  if (back && utcMs(at) >= utcMs(back.backSince)) return now;
  for (const change of changes) {
    if (change.oldPhone !== now || utcMs(at) > utcMs(change.changedAt) + KEEP_DAYS * 86400000) continue;
    now = change.newPhone;
    there = change.there === undefined || Boolean(Number(change.there));
  }
  return there ? now : String(phone);
}

// Returns (phone, atUtc) => phone for a batch of deposits to one game room: each room approved the
// change for itself. `at` that cannot be read counts as before the change.
async function loadMovedPhones(conn, gameRoomId) {
  const [rows] = await conn.query(
    `SELECT old_phone AS oldPhone, new_phone AS newPhone, DATE_FORMAT(decided_at_utc, '%Y-%m-%d %H:%i:%s') AS changedAt,
       EXISTS (SELECT 1 FROM applications member WHERE member.phone = new_phone AND member.game_room_id = asked_room_id) AS there,
       (SELECT DATE_FORMAT(COALESCE(member.signed_up_at_utc, member.submitted_at), '%Y-%m-%d %H:%i:%s') FROM applications member
        WHERE member.phone = old_phone AND member.game_room_id = asked_room_id LIMIT 1) AS backSince
     FROM player_phone_changes WHERE status = 'approved' AND asked_room_id = ? ORDER BY decided_at_utc, id`,
    [gameRoomId],
  );
  return (phone, at) => (rows.length ? currentPhone(rows, phone, at) : String(phone));
}

// The change that took this number away in the last KEEP_DAYS (in one game room, or in any), while
// that player still exists.
async function recentlyMoved(phone, { conn = db, gameRoomId = null } = {}) {
  const [[row]] = await conn.query(
    `SELECT c.new_phone AS newPhone, player.password_hash AS passwordHash FROM player_phone_changes c
     JOIN customers player ON player.phone = c.new_phone
     WHERE c.old_phone = ? AND c.status = 'approved' AND c.decided_at_utc > UTC_TIMESTAMP() - INTERVAL ? DAY
       ${gameRoomId ? 'AND c.asked_room_id = ?' : ''}
     ORDER BY c.id DESC LIMIT 1`,
    [phone, KEEP_DAYS, ...(gameRoomId ? [gameRoomId] : [])],
  );
  return row || null;
}

module.exports = { KEEP_DAYS, currentPhone, loadMovedPhones, recentlyMoved };
