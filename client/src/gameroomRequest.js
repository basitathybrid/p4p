import { cleanRoomCode, ROOM_CODE_DIGITS } from './roomCode.js'

// "Sign up as a gameroom": the form's rules (the server checks the same).
export const NOTE_MAX = 500
export const EMPTY_REQUEST = { ownerName: '', roomName: '', roomCode: '', phone: '', email: '', note: '', website: '' }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const US_PHONE = /^(\+?1)?\d{10}$/

// What is wrong, by field; empty when it can be sent.
export function requestProblems(form) {
  const problems = {}
  if (!form.ownerName.trim()) problems.ownerName = 'Enter your name.'
  if (form.roomName.trim().length < 2) problems.roomName = 'Enter the name of your gameroom.'
  if (!cleanRoomCode(form.roomCode)) problems.roomCode = `The Gameroom ID has ${ROOM_CODE_DIGITS} digits.`
  if (!US_PHONE.test(form.phone.replace(/[\s().-]/g, ''))) problems.phone = 'Enter a valid US phone number.'
  if (!EMAIL.test(form.email.trim())) problems.email = 'Enter a valid email address.'
  return problems
}

// A username for the room's master to start with; the platform owner can change it.
export function suggestedUsername({ roomName, roomCode }) {
  const name = String(roomName).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)
  return name.length >= 3 && /[a-z]/.test(name) ? name : `room${roomCode}`
}

// 12125550100 as people write it.
export function niceUsPhone(phone) {
  const digits = String(phone).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : String(phone)
}
