// Knows when the player opens the app and the gorilla is due on Home: at most once in three hours, on this device.

import { isDue } from './rules.js'

const CAME_KEY = 'p4p_gorilla_came'
const FRESH_MS = 15000 // later than this Home was not what they opened the app for

let openedAt = 0
const listeners = new Set()

const look = () => {
  try { if (isDue(window.localStorage.getItem(CAME_KEY))) openedAt = Date.now() } catch { /* nothing is remembered: he does not come */ }
}

export const isJustOpened = () => openedAt > 0 && Date.now() - openedAt < FRESH_MS
export const forgetOpening = () => { openedAt = 0 }
export function setCame() {
  forgetOpening()
  try { window.localStorage.setItem(CAME_KEY, String(Date.now())) } catch { /* as above */ }
}
export function onOpening(listener) { listeners.add(listener); return () => listeners.delete(listener) }

// A page that loads, or an app that comes back from the background.
if (typeof window !== 'undefined') {
  look()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    look()
    if (isJustOpened()) listeners.forEach((listener) => listener())
  })
}
