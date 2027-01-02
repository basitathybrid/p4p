import { useCallback, useEffect, useState } from 'react'
import config from './config'
import { REFRESH_EVENT, useRefreshes } from './live'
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

// What the player can still win in the free games this week, and who leads in each game: { week, leaders }, or null until it is known.
// `week` itself is null when the games give no points here, or not to this player.
export function useGamesWeek() {
  const refreshes = useRefreshes()
  const [data, setData] = useRemembered('gamesWeek')
  useEffect(() => {
    let current = true
    requestMiniGames(config.REST_API.MiniGames.Me)
      .then(({ week, leaders }) => { if (current) setData({ week, leaders }) })
      .catch((problem) => { if (current && problem.status === 403) setData({ week: null }) })
    return () => { current = false }
  }, [refreshes, setData])
  const setWeek = useCallback((week) => setData((now) => ({ ...now, week })), [setData])
  // The full meter goes into the balance: every other number on the page then loads again.
  const claim = useCallback(async () => {
    const answer = await requestMiniGames(config.REST_API.MiniGames.Claim, { method: 'POST' })
    setData((now) => ({ ...now, week: answer.week }))
    window.dispatchEvent(new Event(REFRESH_EVENT))
    return answer.claimed
  }, [setData])
  return { data, setWeek, claim }
}

// The time now, every 20 seconds, for the countdown to Monday 12 AM. Then the new week is loaded.
export function useCountdown(endsAt) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!endsAt) return undefined
    const end = Date.parse(endsAt)
    const wait = end - Date.now()
    const look = () => setNow(Date.now())
    const timer = setInterval(look, 20000)
    const over = wait > 0 && wait < 2 ** 31 ? setTimeout(() => window.dispatchEvent(new Event(REFRESH_EVENT)), wait + 1500) : null
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(timer); clearTimeout(over); document.removeEventListener('visibilitychange', look) }
  }, [endsAt])
  return now
}
