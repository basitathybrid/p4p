import { useEffect, useState } from 'react'
import config from './config'

// Sent when a supervisor marks cashback as loaded (or undoes it), so the menu number updates.
export const CASHBACK_CHANGED_EVENT = 'p4p:cashback-changed'
// Sent when a supervisor finishes a game account request.
export const ACCOUNTS_CHANGED_EVENT = 'p4p:game-accounts-changed'

// A number on the supervisor's menu and tiles: how many players wait for something.
function useWaiting(url, changedEvent, enabled, refreshKey) {
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    const token = localStorage.getItem('p4p_supervisor_token')
    if (!enabled || !token) return undefined
    const controller = new AbortController()
    const load = () => {
      fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => { if (data) setWaiting(Number(data.waiting) || 0) })
        .catch(() => {})
    }
    load()
    const interval = window.setInterval(load, 60000)
    window.addEventListener(changedEvent, load)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      window.removeEventListener(changedEvent, load)
    }
  }, [url, changedEvent, enabled, refreshKey])
  return enabled ? waiting : 0
}

export const useCashbackWaiting = (enabled, refreshKey) => useWaiting(config.REST_API.Cashback.Summary, CASHBACK_CHANGED_EVENT, enabled, refreshKey)
export const useAccountsWaiting = (enabled, refreshKey) => useWaiting(config.REST_API.GameAccounts.Summary, ACCOUNTS_CHANGED_EVENT, enabled, refreshKey)
