import { useEffect, useState } from 'react'

// A running comment reward with the time it still has now: it counts down by itself and ends on time, without loading
// the page again. `reward` is what the server sent.
export function useCountdown(reward) {
  const [passed, setPassed] = useState({ reward: null, seconds: 0 })
  const open = reward?.state === 'open'
  useEffect(() => {
    if (!open) return undefined
    const from = Date.now()
    const timer = setInterval(() => setPassed({ reward, seconds: (Date.now() - from) / 1000 }), 5000)
    return () => clearInterval(timer)
  }, [open, reward])
  if (!open || passed.reward !== reward) return reward
  const secondsLeft = Math.max(0, reward.secondsLeft - passed.seconds)
  return { ...reward, secondsLeft, state: secondsLeft > 0 ? 'open' : 'ended' }
}
