import { useEffect, useState } from 'react'
import config from './config'
import { useRefreshes } from './live'

// The player's birthday freeplay status, or null while it is off or loading.
export function useBirthdayStatus(enabled) {
  const [birthday, setBirthday] = useState(null)
  const refreshes = useRefreshes()

  useEffect(() => {
    if (!enabled) {
      setBirthday(null)
      return undefined
    }
    const controller = new AbortController()
    const token = window.localStorage.getItem('p4p_customer_token')
    fetch(config.REST_API.Birthday.Me, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => { if (data) setBirthday(data) })
      .catch(() => {})
    return () => controller.abort()
  }, [enabled, refreshes])

  return birthday
}
