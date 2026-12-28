// Keeps the signed-in customer's latest account details in memory while the app is
// open, so returning to a page (for example the dashboard after the chat) can show
// them at once and refresh quietly, instead of a full-screen "Loading your account..."
// each time. Entries belong to the token they were loaded with: after logout or a
// different login they are ignored. Only the banners and promos are also kept on the device, so the
// next visit opens with them in place instead of pushing the page down when they arrive.

const TOKEN_KEY = 'p4p_customer_token'
const entries = new Map()
const KEPT = { banners: 'p4p_kept_banners', promos: 'p4p_kept_promos' }

function currentToken(storage) {
  try {
    return storage ? storage.getItem(TOKEN_KEY) : null
  } catch {
    return null
  }
}

function defaultStorage() {
  return typeof window === 'undefined' ? null : window.localStorage
}

export function recallCustomerData(key, storage = defaultStorage()) {
  const token = currentToken(storage)
  if (!token) return null
  const entry = entries.get(key)
  if (entry) return entry.token === token ? entry.data : null
  if (!KEPT[key]) return null
  try {
    const kept = JSON.parse(storage.getItem(KEPT[key]) || 'null')
    return kept?.id === token.slice(-24) ? kept.data : null
  } catch {
    return null
  }
}

export function rememberCustomerData(key, data, storage = defaultStorage()) {
  const token = currentToken(storage)
  if (!token) return
  entries.set(key, { token, data })
  if (!KEPT[key]) return
  try {
    storage.setItem(KEPT[key], JSON.stringify({ id: token.slice(-24), data }))
  } catch {
    // Private mode or a full device: it is only for speed.
  }
}

export function forgetCustomerData() {
  entries.clear()
}
