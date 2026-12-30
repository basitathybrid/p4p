import { useCallback, useEffect } from 'react'
import config from './config'
import { useRefreshes } from './live'
import { useRemembered } from './useRemembered'

export async function requestMiniGames(url, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store', ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Something went wrong. Please try again.'), { status: response.status })
  return data
}

// What the player can still win in the free games this week: { week }, or null until it is known.
// `week` itself is null when the games give no points here, or not to this player.
export function useGamesWeek() {
  const refreshes = useRefreshes()
  const [data, setData] = useRemembered('gamesWeek')
  useEffect(() => {
    let current = true
    requestMiniGames(config.REST_API.MiniGames.Me)
      .then(({ week }) => { if (current) setData({ week }) })
      .catch((problem) => { if (current && problem.status === 403) setData({ week: null }) })
    return () => { current = false }
  }, [refreshes, setData])
  const setWeek = useCallback((week) => setData({ week }), [setData])
  return { data, setWeek }
}
