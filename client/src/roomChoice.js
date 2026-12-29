// Set at every sign-in and cleared once the player opens a room, so the game room screen
// can't be skipped with the back button, a refresh or by reopening the app.
const CHOICE_KEY = 'p4p_choose_room'
const CHAT = 'chat'
const CHOICE_PATHS = ['/customer/choose-room', '/customer/join-room']

// `forChat`: they came from the home page's Chat button, so the room opens on its chat.
export function askForGameRoom(ask, storage = window.localStorage, forChat = false) {
  if (ask) storage.setItem(CHOICE_KEY, forChat ? CHAT : '1')
  else storage.removeItem(CHOICE_KEY)
}

// The page a chosen room opens on.
export function pageOfChosenRoom(room, storage = window.localStorage) {
  if (storage.getItem(CHOICE_KEY) !== CHAT) return '/customer'
  return room.status === 'approved' ? '/customer/chat' : '/customer/waiting?chat=1'
}

export function mustChooseGameRoom(pathname, storage = window.localStorage) {
  return Boolean(storage.getItem(CHOICE_KEY)) && !CHOICE_PATHS.includes(pathname.replace(/\/+$/, ''))
}

// The rooms a player can open, the one used last first.
export function roomsToChoose(rooms, lastId) {
  const usable = rooms.filter((room) => room.status !== 'rejected')
  return [...usable.filter((room) => room.gameRoomId === lastId), ...usable.filter((room) => room.gameRoomId !== lastId)]
}

// A short list needs no search box.
const SEARCH_FROM = 5
export const needsRoomSearch = (rooms) => rooms.length >= SEARCH_FROM

// Rooms whose name holds every typed word, or whose ID holds the typed number.
export function findRooms(rooms, search) {
  const typed = search.trim().toLowerCase()
  if (!typed) return rooms
  const words = typed.split(/\s+/)
  const digits = typed.replace(/[\s-]/g, '')
  return rooms.filter((room) => {
    const name = String(room.name || '').toLowerCase()
    return words.every((word) => name.includes(word)) || (digits !== '' && String(room.roomCode || '').includes(digits))
  })
}
