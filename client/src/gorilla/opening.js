// Knows when the gorilla is due on Home: the player closed the app and opened it again, or came back to it after three
// hours. A page that only loads again (a refresh, a new version, a link) is neither.

import { isDue, isOpened } from './rules.js'

const CAME_KEY = 'p4p_gorilla_came'
const LEFT_KEY = 'p4p_page_left'
const FRESH_MS = 15000 // back in the app: later than this Home was not what they came for

let opened = false // stays until Home is reached
let backAt = 0
let hiddenAt = 0
const listeners = new Set()

export const isJustOpened = () => opened || (backAt > 0 && Date.now() - backAt < FRESH_MS)
export const forgetOpening = () => { opened = false; backAt = 0 }
export function setCame() {
  forgetOpening()
  try { window.localStorage.setItem(CAME_KEY, String(Date.now())) } catch { /* nothing is remembered: he comes when the app is opened */ }
}
export function onOpening(listener) { listeners.add(listener); return () => listeners.delete(listener) }

if (typeof window !== 'undefined') {
  const read = (store, key) => { try { return window[store].getItem(key) } catch { return null } }
  const forgetLeft = () => { try { window.sessionStorage.removeItem(LEFT_KEY) } catch { /* as above */ } }
  const wentBack = performance.getEntriesByType?.('navigation')[0]?.type === 'back_forward'
  // The phone may drop a page that waits in the background, and load it again: where the browser says so, it was not closed.
  opened = document.wasDiscarded ? isDue(read('localStorage', CAME_KEY)) : isOpened({ leftAt: read('sessionStorage', LEFT_KEY), wentBack })
  forgetLeft()

  // The page moves on while it is seen. Closed from the background, or before he came, it leaves no mark.
  window.addEventListener('pagehide', () => {
    if (opened || (hiddenAt && Date.now() - hiddenAt > 1000)) return
    try { window.sessionStorage.setItem(LEFT_KEY, String(Date.now())) } catch { /* as above */ }
  })
  window.addEventListener('pageshow', (event) => { if (event.persisted) forgetLeft() })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return }
    hiddenAt = 0
    if (!read('localStorage', 'p4p_customer_token')) return // signed out while away: he comes from the room list
    if (isDue(read('localStorage', CAME_KEY))) backAt = Date.now()
    if (isJustOpened()) listeners.forEach((listener) => listener())
  })
}
