import { useEffect, useMemo, useState } from 'react'
import config from './config'
import { recallCustomerData, rememberCustomerData } from './customerCache'
import { orderGames } from './gameOrder'
import { useRefreshes } from './live'

// Home shows three lists at once: they share one question to the server.
let asked = null
function askOrders(refreshes) {
  const token = window.localStorage.getItem('p4p_customer_token')
  if (asked?.token === token && asked.refreshes === refreshes && Date.now() - asked.at < 2000) return asked.answer
  const answer = fetch(config.REST_API.Games.Order, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : null)).catch(() => null)
  asked = { token, refreshes, at: Date.now(), answer }
  return answer
}

// `list`: 'order' (the popular games), 'mini' (the free games) or 'new' (the "New game" banner on Home).
export function useOrderedGames(games, list = 'order') {
  const [order, setOrder] = useState(() => recallCustomerData('gameOrders')?.[list] || [])
  const refreshes = useRefreshes()
  useEffect(() => {
    let current = true
    askOrders(refreshes).then((data) => {
      if (!current || !Array.isArray(data?.order)) return
      const orders = { order: data.order, mini: data.mini || [], new: data.new || [] }
      rememberCustomerData('gameOrders', orders)
      setOrder((known) => (known.join() === orders[list].join() ? known : orders[list]))
    })
    return () => { current = false }
  }, [refreshes, list])
  return useMemo(() => orderGames(games, order), [games, order])
}
