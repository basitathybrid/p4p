import { useEffect, useState } from 'react'

// The time of now, again every half minute, for what counts down in minutes.
export function useNow(every = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), every)
    return () => window.clearInterval(interval)
  }, [every])
  return now
}
