// The business runs on US Eastern time: P3M files are in Eastern time and a customer's
// "day" (daily missions, login streaks) starts at midnight Eastern. These helpers keep that
// true whatever time zone the server or the database happens to be set to.

const TIME_ZONE = 'America/New_York';

const wallFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

const pad = (value) => String(value).padStart(2, '0');

// Eastern wall-clock parts of an instant.
function easternParts(instant) {
  const parts = Object.fromEntries(wallFormatter.formatToParts(instant).map((part) => [part.type, part.value]));
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour) % 24, minute: Number(parts.minute), second: Number(parts.second),
  };
}

function wallString({ year, month, day, hour, minute, second }) {
  return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

// Today's date in Eastern time, as YYYY-MM-DD.
function easternDateString(instant = new Date()) {
  return wallString(easternParts(instant)).slice(0, 10);
}

// A P3M date/time as Eastern wall-clock time ("YYYY-MM-DD HH:MM:SS"), ready to store.
// Times without a zone are Eastern already and are kept exactly as written.
// Times with a zone (Z, +05:00, GMT, EST...) are converted to Eastern.
function toEasternWallTime(value) {
  // P3M writes "EST" after every time, all year. Read it as New York clock time, so summer
  // files (when New York is on EDT) are not shifted by an hour.
  const text = String(value ?? '').trim().replace(/\s+(EST|EDT|ET)$/i, '');
  if (!text) return null;
  // "YYYY-MM-DD" or "YYYY-MM-DD HH:MM[:SS]": read the numbers as written (JavaScript would
  // treat a bare date as UTC midnight).
  const plain = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/);
  if (plain) {
    const [, year, month, day, hour = 0, minute = 0, second = 0] = plain.map((part) => part ?? undefined);
    const fields = { year: +year, month: +month, day: +day, hour: +hour, minute: +minute, second: +second };
    const check = new Date(Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute, fields.second));
    if (check.getUTCMonth() !== fields.month - 1 || check.getUTCDate() !== fields.day || fields.hour > 23
      || fields.minute > 59 || fields.second > 59) return null;
    return wallString(fields);
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  if (/(z|[+-]\d{2}:?\d{2}|\bgmt|\butc|\best|\bedt)$/i.test(text)) return wallString(easternParts(parsed));
  return wallString({
    year: parsed.getFullYear(), month: parsed.getMonth() + 1, day: parsed.getDate(),
    hour: parsed.getHours(), minute: parsed.getMinutes(), second: parsed.getSeconds(),
  });
}

// A stored Eastern wall-clock DATETIME as an ISO string with its Eastern offset,
// e.g. "2026-12-05T20:30:00-05:00", so every browser shows the real moment.
// mysql2 hands DATETIME columns over as Dates built from the stored wall-clock
// fields in the server's own time zone, so the local getters give those fields back.
function easternIso(value) {
  if (value === null || value === undefined || value === '') return null;
  let wall;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    wall = {
      year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate(),
      hour: value.getHours(), minute: value.getMinutes(), second: value.getSeconds(),
    };
  } else {
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!match) return null;
    wall = {
      year: Number(match[1]), month: Number(match[2]), day: Number(match[3]),
      hour: Number(match[4]), minute: Number(match[5]), second: Number(match[6] || 0),
    };
  }
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const target = wallString(wall);
  // Eastern is UTC-5 in winter and UTC-4 in summer: use whichever gives back the same wall time.
  const offsetHours = [-5, -4].find((hours) => wallString(easternParts(new Date(asUtc - hours * 3600000))) === target) ?? -5;
  return `${target.replace(' ', 'T')}${offsetHours < 0 ? '-' : '+'}${pad(Math.abs(offsetHours))}:00`;
}

// Daily missions run 5 AM to 5 AM Eastern, the same 24 hours as each P3M file, and reset at
// the 5 AM upload. A mission day is named by the date it starts on: Dec 1 runs from
// Dec 1 5:00 AM to Dec 2 4:59:59 AM Eastern.
const MISSION_DAY_START_HOUR = 5;

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// The mission day an Eastern wall-clock time ("YYYY-MM-DD HH:MM:SS") belongs to.
function missionDayOfWallTime(wallTime) {
  const match = String(wallTime || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2})/);
  if (!match) return null;
  return Number(match[2]) < MISSION_DAY_START_HOUR ? addDays(match[1], -1) : match[1];
}

// The mission day running right now.
function missionDayString(instant = new Date()) {
  return missionDayOfWallTime(wallString(easternParts(instant)));
}

// Eastern wall-clock start (inclusive) and end (exclusive) of a mission day.
function missionDayBounds(missionDay) {
  const start = `${pad(MISSION_DAY_START_HOUR)}:00:00`;
  return [`${missionDay} ${start}`, `${addDays(missionDay, 1)} ${start}`];
}

module.exports = {
  TIME_ZONE,
  MISSION_DAY_START_HOUR,
  easternDateString,
  toEasternWallTime,
  easternIso,
  addDays,
  missionDayOfWallTime,
  missionDayString,
  missionDayBounds,
};
