import { cleanRoomCode, ROOM_CODE_DIGITS } from './roomCode.js'

// "Sign up as a gameroom": the form's rules (the server checks the same).
export const NOTE_MAX = 500
export const EMPTY_REQUEST = { roomName: '', roomCode: '', ownerName: '', username: '', phone: '', email: '', distributor: '', promoLink: '', note: '', website: '' }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const US_PHONE = /^(\+?1)?\d{10}$/

// example.com/page or https://...; the server decides in the end.
function isLink(value) {
  const typed = value.trim()
  if (/\s/.test(typed) || (/^[a-z][a-z\d+.-]*:/i.test(typed) && !/^https?:/i.test(typed))) return false
  try { return /\.[a-z]{2,}$/i.test(new URL(/^https?:/i.test(typed) ? typed : `https://${typed}`).hostname) } catch { return false }
}

// What is wrong, by field in the order of the form; empty when it can be sent.
export function requestProblems(form, hasProof) {
  const problems = {}
  if (form.roomName.trim().length < 2) problems.roomName = 'Enter the name of your gameroom.'
  if (!cleanRoomCode(form.roomCode)) problems.roomCode = `Please use the ${ROOM_CODE_DIGITS} digits of your GD system.`
  if (!form.ownerName.trim()) problems.ownerName = 'Enter your full name.'
  if (!/^[A-Za-z0-9._-]{3,100}$/.test(form.username.trim()) || !/[A-Za-z]/.test(form.username)) problems.username = 'At least 3 letters or numbers, no spaces.'
  if (!US_PHONE.test(form.phone.replace(/[\s().-]/g, ''))) problems.phone = 'Enter a valid US phone number.'
  if (!EMAIL.test(form.email.trim())) problems.email = 'Enter a valid email address.'
  if (!form.distributor.trim()) problems.distributor = 'Enter the name and contact of your distributor.'
  if (!isLink(form.promoLink)) problems.promoLink = 'Enter the link to your main promotional page.'
  if (!hasProof) problems.proof = 'Upload the proof showing your system number.'
  return problems
}

// 12125550100 as people write it. The space does not break, so a number stays on one line.
export function niceUsPhone(phone) {
  const digits = String(phone).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return digits.length === 10 ? `(${digits.slice(0, 3)})\u00a0${digits.slice(3, 6)}-${digits.slice(6)}` : String(phone)
}
