// Knows when the player has just opened the app, for the gorilla on Home: a new window, or back after a while.

import { isOpening } from './rules.js'

const SEEN_KEY = 'p4p_app_seen'
const FRESH_MS = 15000 // later than this Home was not what they opened the app for

let openedAt = 0
const listeners = new Set()

const look = () => {
  try { if (isOpening(window.sessionStorage.getItem(SEEN_KEY))) openedAt = Date.now() } catch { /* nothing is remembered: he does not come */ }
}
const seen = () => {
  // Loaded again for a new version before he came: it still counts as opened.
  if (isJustOpened()) return
  try { window.sessionStorage.setItem(SEEN_KEY, String(Date.now())) } catch { /* as above */ }
}

export const isJustOpened = () => openedAt > 0 && Date.now() - openedAt < FRESH_MS
export function forgetOpening() {
  openedAt = 0
  seen()
}
export function onOpening(listener) { listeners.add(listener); return () => listeners.delete(listener) }

if (typeof window !== 'undefined') {
  look()
  window.addEventListener('pagehide', seen)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { seen(); return }
    look()
    if (isJustOpened()) listeners.forEach((listener) => listener())
  })
}
