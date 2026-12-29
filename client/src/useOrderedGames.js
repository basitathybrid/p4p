import { useEffect, useMemo, useState } from 'react'
import config from './config'
import { recallCustomerData, rememberCustomerData } from './customerCache'
import { orderGames } from './gameOrder'
import { useRefreshes } from './live'

export function useOrderedGames(games) {
  const [order, setOrder] = useState(() => recallCustomerData('gameOrder') || [])
  const refreshes = useRefreshes()
  useEffect(() => {
    const controller = new AbortController()
    fetch(config.REST_API.Games.Order, { headers: { Authorization: `Bearer ${window.localStorage.getItem('p4p_customer_token')}` }, cache: 'no-store', signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!Array.isArray(data?.order)) return
        rememberCustomerData('gameOrder', data.order)
        setOrder((current) => (current.join() === data.order.join() ? current : data.order))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [refreshes])
  return useMemo(() => orderGames(games, order), [games, order])
}
