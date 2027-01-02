// Banned phone numbers (Damian, 2027-01-02: "ban is better so they never can use the number again"). A ban counts
// in every game room, so only the grandmaster sets or lifts one (inactiveAccounts.js). It holds on the number itself:
// deleting the player does not end it. A banned number is in no game room, which is what every request of a player is
// checked for (auth.js), and it cannot sign up, join a room, or be taken as somebody's new number.
const db = require('./db');

const BANNED_LOGIN = 'This phone number is banned from Play4Perks.';
const BANNED_SIGNUP = 'This phone number can’t be used on Play4Perks.';
const BANNED_STAFF = 'This phone number is banned by the grandmaster.';

async function isBanned(phone, conn = db) {
  const [rows] = await conn.query('SELECT 1 FROM banned_phones WHERE phone = ? LIMIT 1', [phone]);
  return rows.length > 0;
}

module.exports = { BANNED_LOGIN, BANNED_SIGNUP, BANNED_STAFF, isBanned };
