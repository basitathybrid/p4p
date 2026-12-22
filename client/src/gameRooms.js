import config from './config'
import { askForGameRoom } from './roomChoice'

// A player has one login and can belong to several game rooms. Each client shares a room
// link (/r/<game room ID> or /signup?room=<game room ID>); the room it names is kept in
// this browser so the sign-up form and the visitor chat know which room the player came for.

const LINK_KEY = 'p4p_room_link'
const ROOM_CODE_PATTERN = /^\d{3,32}$/

export function cleanRoomCode(value) {
  const code = String(value ?? '').replace(/\s+/g, '')
  return ROOM_CODE_PATTERN.test(code) ? code : ''
}

export function rememberRoomLink(code) {
  const clean = cleanRoomCode(code)
  if (!clean) return ''
  try {
    window.localStorage.setItem(LINK_KEY, clean)
  } catch {
    // Private mode: the link still works for this page.
  }
  return clean
}

// The room code from ?room= in this page's address, else the one remembered from a room link.
export function linkedRoomCode(search = typeof window === 'undefined' ? '' : window.location.search) {
  const fromAddress = cleanRoomCode(new URLSearchParams(search).get('room'))
  if (fromAddress) return rememberRoomLink(fromAddress)
  try {
    return cleanRoomCode(window.localStorage.getItem(LINK_KEY))
  } catch {
    return ''
  }
}

// { name, roomCode } of a game room, or null when there is no such room.
export async function lookUpGameRoom(code) {
  const clean = cleanRoomCode(code)
  if (!clean) return null
  const response = await fetch(config.REST_API.GameRooms.Lookup(clean))
  if (response.status === 404) return null
  if (!response.ok) throw new Error('Unable to look up the game room.')
  const data = await response.json()
  return data.gameRoom || null
}

export const ROOM_STATUS_LABELS = {
  approved: '',
  pending_review: 'Waiting for approval',
  rejected: 'Not approved',
}

// Opens another of the player's rooms: a new sign-in for that room, then a full page load so
// every page loads that room's points, missions and settings (cached data belongs to the old
// sign-in, so none of it is reused).
export async function switchGameRoom(gameRoomId) {
  const token = window.localStorage.getItem('p4p_customer_token')
  const response = await fetch(config.REST_API.GameRooms.Switch(gameRoomId), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.token) throw new Error(data.message || 'Unable to open this game room.')
  window.localStorage.setItem('p4p_customer_token', data.token)
  askForGameRoom(false)
  window.location.assign('/customer')
}
