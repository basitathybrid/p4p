// The sign-up that waits for its text code, kept on this device. Leaving the page to read the
// text (in Facebook's own browser that closes it) then brings the player back to the code.
// No password in here: only the number and a key that is worth nothing without the code.
const KEY = 'p4p_open_signup'
const KEPT_MS = 30 * 60 * 1000

const store = () => {
  try { return window.localStorage } catch { return null }
}

export function keepSignup({ phone, signupKey, roomName = '', asked = false }, storage = store(), now = Date.now()) {
  try { storage.setItem(KEY, JSON.stringify({ phone, signupKey, roomName, asked, until: now + KEPT_MS })) } catch { /* private window: the page still works */ }
}

export function openSignup(storage = store(), now = Date.now()) {
  try {
    const kept = JSON.parse(storage.getItem(KEY))
    if (kept?.phone && kept.signupKey && kept.until > now && kept.until <= now + KEPT_MS) return kept
    storage.removeItem(KEY)
  } catch { /* nothing kept */ }
  return null
}

export function forgetSignup(storage = store()) {
  try { storage.removeItem(KEY) } catch { /* nothing kept */ }
}
