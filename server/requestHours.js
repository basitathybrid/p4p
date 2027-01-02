// Damian, 2027-01-02: no game account or game credit requests from 10 PM to 10 AM on Fridays and Saturdays (US Eastern);
// from Sunday 10 AM they are open 24 hours again. Switched per game room with the feature `weekend_away`.
const { requestRoomId } = require('./gameRooms');
const { isFeatureOn } = require('./roomFeatures');
const { addDays, easternDateString, easternIso } = require('./easternTime');

const NIGHTS = [5, 6]; // Friday and Saturday
const HOUR = '10:00:00';
const LATE = '22:00:00';
const dayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();

// The closed hours we are in, or else the next ones: { from, until, message }.
function closedHours(now = new Date()) {
  for (let day = addDays(easternDateString(now), -1); ; day = addDays(day, 1)) {
    if (!NIGHTS.includes(dayOf(day))) continue;
    const until = easternIso(`${addDays(day, 1)} ${HOUR}`);
    if (Date.parse(until) <= now.getTime()) continue;
    const back = dayOf(day) === 5 ? 'We open again on Saturday at 10 AM.' : 'We are back 24 hours a day from Sunday at 10 AM.';
    return { from: easternIso(`${day} ${LATE}`), until, message: `No requests from 10 PM to 10 AM on Fridays and Saturdays. ${back} All times are US Eastern.` };
  }
}

const hours = {
  closedHours,
  now: () => new Date(),
  // For the player's page: null when the game room takes requests at any time.
  ofRoom: async (gameRoomId) => (await isFeatureOn(gameRoomId, 'weekend_away') ? closedHours(hours.now()) : null),
  // Before a player's own request.
  async open(req, res, next) {
    try {
      const closed = await hours.ofRoom(requestRoomId(req));
      if (!closed || Date.parse(closed.from) > hours.now().getTime()) return next();
      return res.status(403).json({ success: false, code: 'REQUESTS_CLOSED', message: closed.message, hours: closed });
    } catch (error) {
      console.error('check request hours failed:', error);
      return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to send your request. Please try again.' });
    }
  },
};
module.exports = hours;
