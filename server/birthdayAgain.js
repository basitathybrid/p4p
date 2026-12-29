// Players whose ID photo from before Didit was deleted were told to verify again (a notice with the
// key below). Until they have, the app asks them each time they open it.
const db = require('./db');

const NOTICE_KEY = 'birthday-use-didit';

// SQL that is true for a player in `a` (applications) who still has to: told so, not verified, and
// nothing being checked right now.
function verifyAgainSql(a = 'a') {
  const same = (table, phone = 'customer_phone') => `${table}.${phone} = ${a}.phone AND ${table}.game_room_id = ${a}.game_room_id`;
  return `EXISTS (SELECT 1 FROM notifications told WHERE told.recipient_role = 'customer' AND ${same('told', 'recipient_id')} AND told.event_key LIKE '${NOTICE_KEY}%')
    AND NOT EXISTS (SELECT 1 FROM customer_birthdays done WHERE ${same('done')})
    AND NOT EXISTS (SELECT 1 FROM birthday_verifications sent WHERE ${same('sent')} AND sent.status = 'pending')
    AND NOT EXISTS (SELECT 1 FROM birthday_id_checks running WHERE ${same('running')} AND running.finished_at_utc IS NULL AND running.returned_at_utc IS NOT NULL)`;
}

async function mustVerifyAgain(phone, gameRoomId) {
  const [[row]] = await db.query(`SELECT 1 AS yes FROM applications a WHERE a.phone = ? AND a.game_room_id = ? AND a.status = 'approved' AND ${verifyAgainSql('a')}`, [phone, gameRoomId]);
  return Boolean(row);
}

module.exports = { NOTICE_KEY, verifyAgainSql, mustVerifyAgain };
