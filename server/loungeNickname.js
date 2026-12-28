// The optional name a player goes by in the Golden Dragon Lounge of a game room (Damian,
// 2026-12-28). Other players see it instead of their real name; staff see both.
const MIN_LENGTH = 3;
const MAX_LENGTH = 20;
const STAFF_WORDS = new Set(['admin', 'administrator', 'mod', 'moderator', 'official', 'owner', 'payfe', 'staff', 'supervisor', 'support']);

const cleanNickname = (value) => (typeof value === 'string' ? value.normalize('NFC').replace(/\s+/g, ' ').trim() : '');

// Why this nickname cannot be used, or null when it can.
function nicknameProblem(nickname) {
  const length = [...nickname].length;
  if (length < MIN_LENGTH || length > MAX_LENGTH) return `Nicknames have ${MIN_LENGTH} to ${MAX_LENGTH} characters.`;
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'’-]*$/u.test(nickname) || !/\p{L}/u.test(nickname)) {
    return 'Use letters and numbers. Spaces, dots, dashes and _ are fine too.';
  }
  if (nickname.replace(/\P{N}/gu, '').length >= 7) return 'For your safety, don’t use a phone number or game ID.';
  const words = nickname.toLowerCase().split(/\P{L}+/u);
  if (words.some((word) => STAFF_WORDS.has(word)) || nickname.toLowerCase().replace(/[^a-z0-9]/g, '').includes('play4perks')) {
    return 'This looks like a staff name. Please choose another one.';
  }
  return null;
}

// Someone else in this game room already goes by it: a nickname, a player's real name, or staff.
async function nicknameTaken(conn, nickname, phone, gameRoomId) {
  const [rows] = await conn.query(
    `SELECT 1 FROM applications WHERE game_room_id = ? AND phone <> ? AND (lounge_nickname = ? OR name = ?)
     UNION ALL SELECT 1 FROM supervisors WHERE game_room_id = ? AND (full_name = ? OR username = ?)
     UNION ALL SELECT 1 FROM basic_users WHERE game_room_id = ? AND (full_name = ? OR username = ?)
     UNION ALL SELECT 1 FROM game_rooms WHERE id = ? AND name = ? LIMIT 1`,
    [gameRoomId, phone, nickname, nickname, gameRoomId, nickname, nickname, gameRoomId, nickname, nickname, gameRoomId, nickname],
  );
  return rows.length > 0;
}

module.exports = { MAX_LENGTH, cleanNickname, nicknameProblem, nicknameTaken };
