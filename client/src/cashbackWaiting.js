import { useEffect, useState } from 'react'
import config from './config'

// Sent when a supervisor marks cashback as loaded (or undoes it), so the menu number updates.
export const CASHBACK_CHANGED_EVENT = 'p4p:cashback-changed'

// How many players have cashback to load, for the number on the supervisor's menu and tiles.
export function useCashbackWaiting(enabled, refreshKey) {
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    const token = localStorage.getItem('p4p_supervisor_token')
    if (!enabled || !token) return undefined
    const controller = new AbortController()
    const load = () => {
      fetch(config.REST_API.Cashback.Summary, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => { if (data) setWaiting(Number(data.waiting) || 0) })
        .catch(() => {})
    }
    load()
    const interval = window.setInterval(load, 60000)
    window.addEventListener(CASHBACK_CHANGED_EVENT, load)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      window.removeEventListener(CASHBACK_CHANGED_EVENT, load)
    }
  }, [enabled, refreshKey])
  return enabled ? waiting : 0
}
