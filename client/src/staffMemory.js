import { tokenRole } from './staffRole.js'
import { useCallback, useState } from 'react'

// What a supervisor's or basic user's Home showed last, so coming back to it shows the same at once while
// the newest loads. In memory only, and only for the sign-in it was loaded with: another game room has
// another sign-in, so nothing of one room is ever shown in the next.
const TOKEN_KEYS = { supervisor: 'p4p_supervisor_token', basic: 'p4p_basic_token' }
const entries = new Map()

const deviceStorage = () => (typeof window === 'undefined' ? null : window.localStorage)
const tokenOf = (role, storage) => (storage && TOKEN_KEYS[role] ? storage.getItem(TOKEN_KEYS[tokenRole(role)]) : null)

export function recallStaffData(role, key, storage = deviceStorage()) {
  const token = tokenOf(role, storage)
  const entry = entries.get(`${role}:${key}`)
  return token && entry?.token === token ? entry.data : null
}

export function rememberStaffData(role, key, data, storage = deviceStorage()) {
  const token = tokenOf(role, storage)
  if (token) entries.set(`${role}:${key}`, { token, data })
}

// Like useState, starting with what was there last time.
export function useStaffRemembered(role, key, initial = null) {
  const [value, setValue] = useState(() => recallStaffData(role, key) ?? initial)
  const remember = useCallback((next) => setValue((now) => {
    const latest = typeof next === 'function' ? next(now) : next
    rememberStaffData(role, key, latest)
    return latest
  }), [role, key])
  return [value, remember]
}
