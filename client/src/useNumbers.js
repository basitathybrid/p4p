import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useRefreshes } from './live'
import { staffPath, staffToken } from './staffRole'

// The numbers of a view of the Analytics page for the chosen days: { data, error, loading }.
export function useNumbers(url, { range, dates }, room = '') {
  const [state, setState] = useState({ data: null, error: '', loading: true })
  const refreshes = useRefreshes()
  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ range, ...(range === 'custom' ? dates : {}), ...(room ? { room } : {}) })
    setState((now) => ({ ...now, loading: true }))
    fetch(`${url}?${params}`, { cache: 'no-store', signal: controller.signal, headers: { Authorization: `Bearer ${staffToken()}` } })
      .then(async (response) => {
        const data = await response.json().catch(() => null)
        if (!response.ok || !data) throw new Error(data?.message || 'Unable to load the numbers. Please try again.')
        setState({ data, error: '', loading: false })
      })
      .catch((problem) => { if (!controller.signal.aborted) setState((now) => ({ ...now, error: problem.message, loading: false })) })
    return () => controller.abort()
  }, [url, range, dates, room, refreshes])
  return state
}

export function useOpenPlayer() {
  const navigate = useNavigate()
  return (phone) => navigate(staffPath('/supervisor/customers'), { state: { phone } })
}
