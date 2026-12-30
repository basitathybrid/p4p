import { onBasicPages } from './staffRole'
import { useEffect, useState } from 'react'
import config from './config'

// Whether the signed-in supervisor is the master account (the only one who can change
// the home banners). The server checks this on every change; this only decides what to show.

const CACHE_KEY = 'p4p_supervisor_master'

function cached(token) {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(CACHE_KEY) || 'null')
    return value && value.token === token ? value.isMaster : null
  } catch {
    return null
  }
}

// true or false, or null until it is known.
export function useMasterAccess(enabled = true) {
  // A supervisor's page a basic user was given comes with all that can be done on it; the server checks each change.
  const given = enabled && onBasicPages()
  const token = typeof window !== 'undefined' && !given ? window.localStorage.getItem('p4p_supervisor_token') : null
  const [isMaster, setIsMaster] = useState(() => (enabled && token ? cached(token) : false))

  useEffect(() => {
    if (!enabled || !token) return undefined
    const controller = new AbortController()
    fetch(config.REST_API.Banners.Access, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return
        const value = Boolean(data.isMaster)
        setIsMaster(value)
        window.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ token, isMaster: value }))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [enabled, token])

  return given || isMaster
}

export const useIsMasterSupervisor = (enabled = true) => Boolean(useMasterAccess(enabled))
