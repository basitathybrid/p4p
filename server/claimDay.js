// Players can turn points into game credit every day, unless staff choose one day of the week.
// That day runs 5 AM to 5 AM Eastern, like a mission day: Monday is open from Monday 5 AM until Tuesday 5 AM.
const { MISSION_DAY_START_HOUR, addDays, easternIso, missionDayString } = require('./easternTime');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DEFAULT_CLAIM_DAY = null; // every day, until staff choose one in Game Credit's configuration

const startOf = (date) => new Date(easternIso(`${date} ${String(MISSION_DAY_START_HOUR).padStart(2, '0')}:00:00`)).toISOString();

// `day` is 0 (Sunday) to 6, or null for every day. `opensAt` is the next time it opens, so a
// week ahead while it is open.
function claimWindow(day, now = new Date()) {
  if (day === null) return { day: null, open: true, opensAt: null, closesAt: null };
  const today = missionDayString(now);
  const ahead = (day - new Date(`${today}T00:00:00Z`).getUTCDay() + 7) % 7;
  const open = ahead === 0;
  return { day, open, opensAt: startOf(addDays(today, ahead || 7)), closesAt: open ? startOf(addDays(today, 1)) : null };
}

const isClaimDay = (value) => value === null || (Number.isInteger(value) && value >= 0 && value <= 6);

module.exports = { DAY_NAMES, DEFAULT_CLAIM_DAY, claimWindow, isClaimDay };
