import { useRef, useState } from 'react'

// Small helpers for the players' animations. How they look is in liveliness.css.

// What the value was before its latest change, or null while it has not changed yet.
export function useBefore(value) {
  const [seen, setSeen] = useState({ value, before: null })
  if (seen.value !== value) setSeen({ value, before: seen.value })
  return seen.value === value ? seen.before : seen.value
}

// Newest notification the player has not read, as a number; 0 when there is none.
export const newestUnread = (notifications) =>
  notifications.reduce((newest, { id, readAt }) => (readAt ? newest : Math.max(newest, Number(id) || 0)), 0)

// The header is built again after a game, so these are kept outside it: the shine is for opening the
// app, and the bell only swings for a message it has not swung for yet.
let shone = false
let rungFor = 0

export function useLogoShine(enabled) {
  const [shining, setShining] = useState(enabled && !shone)
  return { shining, onShone: () => { shone = true; setShining(false) } }
}

export function useBellRing(enabled) {
  const [ringing, setRinging] = useState(false)
  const latest = useRef(enabled)
  latest.current = enabled
  return {
    ringing,
    onRung: () => setRinging(false),
    ringFor(notifications) {
      const newest = newestUnread(notifications)
      if (!latest.current || newest <= rungFor) return
      rungFor = newest
      setRinging(true)
    },
  }
}
