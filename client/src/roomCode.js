// Every game room ID is this many digits (the server checks the same).
export const ROOM_CODE_DIGITS = 7
const ROOM_CODE_PATTERN = new RegExp(`^\\d{${ROOM_CODE_DIGITS}}$`)

// What may be typed in a game room ID box: digits, up to a full ID.
export const typedRoomCode = (value) => String(value ?? '').replace(/\D/g, '').slice(0, ROOM_CODE_DIGITS)

export function cleanRoomCode(value) {
  const code = String(value ?? '').replace(/\s+/g, '')
  return ROOM_CODE_PATTERN.test(code) ? code : ''
}

// Why a form can't go on with this game room yet, or '' once a registered one is chosen.
export function roomProblem(roomCode, { room, notFound, failed, chosen }) {
  if (!String(roomCode || '').trim()) return 'Enter your game room ID.'
  if (!cleanRoomCode(roomCode)) return `The game room ID has ${ROOM_CODE_DIGITS} digits.`
  if (notFound) return 'We could not find that game room ID. Check the number with your game room.'
  if (failed) return 'We could not check this game room ID. Please try again.'
  if (!room) return 'Checking the game room ID. Please try again in a moment.'
  return chosen ? '' : 'Tap the name of your game room to choose it.'
}
