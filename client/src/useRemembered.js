import { useCallback, useState } from 'react'
import { recallCustomerData, rememberCustomerData } from './customerCache'

// Like useState, but a player who comes back to a page sees what was there last time at once,
// while the page quietly loads the newest. Kept in memory only, for the signed-in player.
export function useRemembered(key, initial = null) {
  const [value, setValue] = useState(() => recallCustomerData(key) ?? initial)
  const remember = useCallback((next) => setValue((now) => {
    const latest = typeof next === 'function' ? next(now) : next
    rememberCustomerData(key, latest)
    return latest
  }), [key])
  return [value, remember]
}
