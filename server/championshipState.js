// The Referral Championship's settings and dates. Kept apart from championship.js, because the
// referral codes and the room's features ask here too.
const { addDays, easternIso } = require('./easternTime');

// The official rules name Freeplay Kingz and its sponsor, so only that room can hold it.
const CONTEST_ROOM_ID = 1;
// The prize has a short name for the pictures and a full name and a value (US dollars) for the
// official rules. Its picture is kept with the promos' pictures (promoPicture.js).
const DEFAULTS = { start: '2027-01-01', end: '2027-01-30', loginDays: 5, minReferrals: 20, prizeName: '55” Smart TV', prizeFull: 'Samsung 55-inch Smart TV', prizeValue: 599 };
const PRIZE = ['prizeName', 'prizeFull', 'prizeValue'];

const parseJson = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

// First moment and the moment just after the last day, Eastern.
const contestTimes = ({ start, end }) => ({ startsAt: easternIso(`${start} 00:00:00`), endsAt: easternIso(`${addDays(end, 1)} 00:00:00`) });

// 'soon' | 'on' | 'over'
function contestState(rules, now = new Date()) {
  const { startsAt, endsAt } = contestTimes(rules);
  return now < new Date(startsAt) ? 'soon' : now < new Date(endsAt) ? 'on' : 'over';
}

async function getContest(conn, gameRoomId) {
  if (Number(gameRoomId) !== CONTEST_ROOM_ID) return null;
  const [[row]] = await conn.query('SELECT enabled, removed, rules, winner, updated_by FROM championships WHERE game_room_id = ?', [gameRoomId]);
  return {
    enabled: Boolean(Number(row?.enabled)),
    // Nobody added it yet, or staff took it off their list.
    removed: !row || Boolean(Number(row.removed)),
    rules: { ...DEFAULTS, ...(row ? parseJson(row.rules) : {}) },
    winner: row?.winner ? parseJson(row.winner) : null,
    updatedBy: row?.updated_by || '',
  };
}

const isContestShown = async (conn, gameRoomId) => Boolean((await getContest(conn, gameRoomId))?.enabled);

// Whether links for it should work: from switching on until it ends.
async function isContestRunning(conn, gameRoomId) {
  const contest = await getContest(conn, gameRoomId);
  if (!contest?.enabled || contestState(contest.rules) === 'over') return false;
  return require('./roomFeatures').isFeatureOn(gameRoomId, 'promos', conn);
}

module.exports = { CONTEST_ROOM_ID, DEFAULTS, PRIZE, contestTimes, contestState, getContest, isContestShown, isContestRunning };
