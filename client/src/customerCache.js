// Keeps the signed-in customer's latest account details in memory while the app is
// open, so returning to a page (for example the dashboard after the chat) can show
// them at once and refresh quietly, instead of a full-screen "Loading your account..."
// each time. Entries belong to the token they were loaded with: after logout or a
// different login they are ignored. Nothing is written to disk.

const TOKEN_KEY = 'p4p_customer_token'
const entries = new Map()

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
  const entry = entries.get(key)
  if (!token || !entry || entry.token !== token) return null
  return entry.data
}

export function rememberCustomerData(key, data, storage = defaultStorage()) {
  const token = currentToken(storage)
  if (!token) return
  entries.set(key, { token, data })
}

export function forgetCustomerData() {
  entries.clear()
}
