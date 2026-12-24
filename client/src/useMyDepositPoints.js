import { useEffect, useState } from 'react'
import config from './config'
import { recallCustomerData, rememberCustomerData } from './customerCache'

// The player's points on big deposits, or null while loading and when they are off.
export function useMyDepositPoints(enabled) {
  const [points, setPoints] = useState(() => recallCustomerData('depositPoints'))
  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    fetch(config.REST_API.Customer.DepositPoints, { headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` }, cache: 'no-store', signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return
        rememberCustomerData('depositPoints', data.depositPoints)
        setPoints(data.depositPoints)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [enabled])
  return enabled ? points : null
}
