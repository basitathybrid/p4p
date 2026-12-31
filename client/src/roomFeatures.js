import { tokenRole } from './staffRole'
import { useEffect, useState } from 'react'
import config from './config'
import { linkedRoomCode } from './gameRooms'
import { REFRESH_EVENT } from './live'

// Features the platform owner switches on or off for each game room. The server blocks a
// switched-off feature; this only decides which menus, tiles and pages to show.

const TOKEN_KEYS = {
  customer: 'p4p_customer_token',
  supervisor: 'p4p_supervisor_token',
  basic: 'p4p_basic_token',
}
const CACHE_KEY = 'p4p_room_features'
const ALL_ON = Object.freeze({ features: {}, platformOwner: false })

export { featureForPath, isChatLocked, isOn, isPathOn, mayOpenRoomPage } from './roomFeaturePaths.js'

function tokenFor(role) {
  if (typeof window === 'undefined') return null
  return role ? window.localStorage.getItem(TOKEN_KEYS[tokenRole(role)]) : null
}

// Visitors who came from a client's room link see that room's features.
function cacheId(token) {
  return token ? token.slice(-24) : `visitor:${linkedRoomCode()}`
}

function readCache(token) {
  try {
    const value = JSON.parse(window.localStorage.getItem(CACHE_KEY) || 'null')
    return value && value.id === cacheId(token) ? value.data : null
  } catch {
    return null
  }
}

// One request per sign-in, shared by every component that asks.
const pending = new Map()

function load(token) {
  const id = cacheId(token)
  if (!pending.has(id)) {
    const roomCode = token ? '' : linkedRoomCode()
    const url = roomCode ? `${config.REST_API.Features.Mine}?room=${encodeURIComponent(roomCode)}` : config.REST_API.Features.Mine
    const request = fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return null
        const value = { features: data.features || {}, platformOwner: Boolean(data.platformOwner) }
        window.localStorage.setItem(CACHE_KEY, JSON.stringify({ id, data: value }))
        return value
      })
      .catch(() => null)
    request.finally(() => setTimeout(() => {
      if (pending.get(id) === request) pending.delete(id)
    }, 30000))
    pending.set(id, request)
  }
  return pending.get(id)
}

const CHANGED_EVENT = 'p4p:room-features-changed'

// The platform owner may have switched something: ask once more, while the menus stay as they are.
if (typeof window !== 'undefined') window.addEventListener(REFRESH_EVENT, () => { pending.clear(); window.dispatchEvent(new Event(CHANGED_EVENT)) })

// After the platform owner changes a switch, so this browser's menus catch up at once.
export function forgetRoomFeatures() {
  pending.clear()
  try {
    window.localStorage.removeItem(CACHE_KEY)
  } catch {
    // Private mode: nothing was saved.
  }
  window.dispatchEvent(new Event(CHANGED_EVENT))
}

// `role` is the dashboard being shown (customer, supervisor or basic); leave it out on the
// public home page.
export function useRoomFeatures(role) {
  const token = tokenFor(role)
  const [state, setState] = useState(() => readCache(token) || ALL_ON)

  useEffect(() => {
    let active = true
    const refresh = () => load(token).then((value) => {
      if (active && value) setState((now) => (JSON.stringify(now) === JSON.stringify(value) ? now : value))
    })
    refresh()
    window.addEventListener(CHANGED_EVENT, refresh)
    return () => {
      active = false
      window.removeEventListener(CHANGED_EVENT, refresh)
    }
  }, [token])

  return state
}
