// A player who was away from the app for half an hour starts again at the sign-in page, where their face
// or fingerprint opens by itself (Damian, 2026-12-31): then a room is tapped, and that tap also lets the
// gorilla roar with sound. Only where that sign-in is on, so nobody has to type a password for it.
// Unlike Log Out, notifications stay on. Staff are never signed out by this.
import { isPasskeyMine } from './passkey.js'

const SEEN_KEY = 'p4p_seen_at'
const TOKEN_KEY = 'p4p_customer_token'
const AWAY_MS = 30 * 60 * 1000
const TICK_MS = 60 * 1000 // a phone may end the app without a word

// `seenAt`: when the app was last on the screen of this device. Nothing known, or a clock that was changed: not away.
export const wasAway = (seenAt, now = Date.now()) => Number(seenAt) > 0 && now - Number(seenAt) >= AWAY_MS
export const isChat = (path) => /^\/customer\/chat(\/|\?|$)/.test(path || '')

const read = (key) => { try { return window.localStorage.getItem(key) } catch { return null } }
const markSeen = () => { try { window.localStorage.setItem(SEEN_KEY, String(Date.now())) } catch { /* private window: nobody is signed out */ } }

// Signs the player out when it is time, and says whether it did.
export function leaveIfAway(now = Date.now()) {
  if (!read(TOKEN_KEY) || !wasAway(read(SEEN_KEY), now) || !isPasskeyMine()) return false
  for (const key of [TOKEN_KEY, 'p4p_customer_phone', 'p4p_choose_room']) window.localStorage.removeItem(key)
  if (read('p4p_user_role') === 'customer') window.localStorage.removeItem('p4p_user_role')
  return true
}

const listeners = new Set()
export function onAway(listener) { listeners.add(listener); return () => listeners.delete(listener) }

// Called once, before the page is drawn.
export function watchAway() {
  const look = () => {
    if (document.hidden) return
    const left = leaveIfAway()
    markSeen()
    if (left) listeners.forEach((listener) => listener())
  }
  // Opened anew: the page itself goes on to the sign-in page. From a chat notification, the chat opens after it.
  if (leaveIfAway() && /^\/customer(\/|$)/.test(window.location.pathname)) {
    window.history.replaceState({ usr: { chat: isChat(window.location.pathname) }, key: 'away' }, '', '/login')
  }
  if (!document.hidden) markSeen()
  // On the window and first, so nothing else starts on a page that is about to go.
  window.addEventListener('visibilitychange', () => { if (document.hidden) markSeen(); else look() }, true)
  window.addEventListener('pageshow', (event) => { if (event.persisted) look() })
  window.setInterval(() => { if (!document.hidden) look() }, TICK_MS)
}
