// The Mobile ID a game credit is loaded to: the number the game gave the player (M-665-778-889)
// or the name they changed it to. The same rules as client/src/playerMobileId.js.
const FULL_NUMBER = /^m?[\s-]*(\d{3})[\s-]*(\d{3})[\s-]*(\d{3})$/i;
const UNFINISHED_NUMBER = /^m[\s-]+\d[\s\d-]*$/i;
const MAX_LENGTH = 64;

function cleanMobileId(value) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2060\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim();
  const number = text.match(FULL_NUMBER);
  return number ? `M-${number[1]}-${number[2]}-${number[3]}` : text;
}

const digits = (value) => String(value ?? '').replace(/\D/g, '');

// What a player typed for a claim: { mobileId } or { problem }. Players also typed their game room
// ID or phone number here, so those are caught.
function readClaimMobileId(value, { roomCode, phone } = {}) {
  const mobileId = cleanMobileId(value);
  if (!mobileId || !/[\p{L}\p{N}]/u.test(mobileId)) return { problem: 'Enter your Mobile ID. We need it to add your credit.' };
  if (mobileId.length > MAX_LENGTH) return { problem: `Your Mobile ID can be up to ${MAX_LENGTH} characters.` };
  if (!FULL_NUMBER.test(mobileId) && UNFINISHED_NUMBER.test(mobileId)) return { problem: 'This Mobile ID is not complete. Enter all 9 digits, e.g. M-665-778-889, or the name you changed it to.' };
  if (/^[\d\s()+-]+$/.test(mobileId)) {
    if (roomCode && digits(mobileId) === String(roomCode)) return { problem: 'This is the game room ID. Enter your own Mobile ID.' };
    if (phone && digits(mobileId).slice(-10) === digits(phone).slice(-10)) return { problem: 'This is your phone number. Enter your Mobile ID from the game.' };
  }
  return { mobileId };
}

const sameMobileId = (a, b) => cleanMobileId(a).toLowerCase() === cleanMobileId(b).toLowerCase();

module.exports = { cleanMobileId, readClaimMobileId, sameMobileId };
