// The Player Mobile ID is either the number the game gave the player (M-665-778-889) or the
// name the player changed it to, which can hold any characters. Used by sign-up and by Add Gameroom.
export const MOBILE_ID_MAX = 64
export const MOBILE_ID_HINT = 'ID or nickname'
export const MOBILE_ID_LATER = 'No Mobile ID yet? Leave it empty. You can ask for one after this.'

const FULL_NUMBER = /^m?[\s-]*(\d{3})[\s-]*(\d{3})[\s-]*(\d{3})$/i
// Starts like the number (M-665…) but digits are missing or too many: a typing mistake.
const UNFINISHED_NUMBER = /^m[\s-]+\d[\s\d-]*$/i

// What is saved: the number always written the same way, a name as the player typed it.
export function cleanMobileId(value) {
  const text = String(value || '').trim().replace(/\s+/g, ' ')
  const number = text.match(FULL_NUMBER)
  return number ? `M-${number[1]}-${number[2]}-${number[3]}` : text
}

// Why it cannot be used, or an empty text when it is fine.
export function mobileIdProblem(value) {
  const text = cleanMobileId(value)
  if (!text) return 'Enter your player mobile ID.'
  if (FULL_NUMBER.test(text)) return ''
  if (UNFINISHED_NUMBER.test(text)) return 'This ID is not complete. Enter all 9 digits, e.g. M-665-778-889, or the name you changed it to.'
  if (text.length > MOBILE_ID_MAX) return `Your ID can be up to ${MOBILE_ID_MAX} characters.`
  return ''
}

// At sign-up and when joining a room it may stay empty: a new player gets one with their first game account.
export const optionalMobileIdProblem = (value) => (cleanMobileId(value) ? mobileIdProblem(value) : '')
