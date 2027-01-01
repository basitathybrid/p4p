import { useEffect, useState } from 'react'
import config from './config'

// The platform owner's game rooms: opening one, freezing, deleting, and the private link with
// which its master chooses a password. The server checks every step.

const token = () => window.localStorage.getItem('p4p_supervisor_token')
const CHANGED = 'p4p:owner-rooms-changed'
export const ownerRoomsChanged = () => window.dispatchEvent(new Event(CHANGED))

// `action` is switch, freeze, unfreeze, delete, keep or password-link.
export async function changeRoom(id, action, body) {
  const response = await fetch(config.REST_API.OwnerRooms.Action(id, action), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Unable to change the game room.')
  return data
}

// Works in another room like its own staff. A full page load, so nothing of the last room stays.
// `page`, if given, is the page to open there, with what it gets along (never in the address).
export async function openOwnerRoom(id, page = null) {
  const data = await changeRoom(id, 'switch')
  window.localStorage.setItem('p4p_supervisor_token', data.token)
  if (!page) { window.location.assign('/supervisor'); return }
  window.history.pushState({ usr: page.state, key: 'owner-room' }, '', page.path)
  window.location.reload()
}

export function useOwnerRooms(enabled) {
  const [state, setState] = useState({ rooms: [], currentId: null })
  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    const load = () => fetch(config.REST_API.OwnerRooms.List, { headers: { Authorization: `Bearer ${token()}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => { if (data) setState({ rooms: data.rooms, currentId: data.gameRoomId }) })
      .catch(() => {})
    load()
    window.addEventListener(CHANGED, load)
    return () => { controller.abort(); window.removeEventListener(CHANGED, load) }
  }, [enabled])
  return state
}

// The secret stays behind the #, so it is never sent to a server or kept in its logs.
export const passwordLinkFor = (passwordToken) => `${window.location.origin}/set-password#${passwordToken}`

export const longDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
