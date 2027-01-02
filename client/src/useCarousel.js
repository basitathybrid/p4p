import { useEffect, useRef, useState } from 'react'

const REST_MS = 5000 // after a finger, a mouse or the keyboard was on it

// A row of full-width slides that goes round by itself, without an end. The row holds the slides twice; past
// the first set it jumps back by one set, which looks the same. It rests while somebody uses it, while it is out
// of sight and for who asked their device for less motion. `place` is the slide in view.
export function useCarousel({ stepMs }) {
  const track = useRef(null)
  const turn = useRef(() => {})
  const [place, setPlace] = useState(0)
  useEffect(() => {
    const row = track.current
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let [settled, seen, held, restUntil] = [0, false, false, 0]
    const count = () => row.querySelectorAll('a').length / 2
    const wide = () => row.clientWidth
    const now = () => Math.round(row.scrollLeft / wide())
    const jump = (by) => row.scrollTo({ left: row.scrollLeft + by, behavior: 'instant' })
    const go = (to) => row.scrollTo({ left: to * wide(), behavior: still.matches ? 'instant' : 'smooth' })
    const rest = () => { restUntil = Date.now() + REST_MS }
    // At the start a finger can also pull the row back.
    const touch = () => {
      held = true
      if (row.scrollLeft < 1) jump(count() * wide())
    }
    const release = () => { held = false; rest() }
    const onScroll = () => {
      if (!wide()) return
      setPlace(now() % count())
      clearTimeout(settled)
      settled = setTimeout(() => { if (!held && row.scrollLeft >= count() * wide() - 1) jump(-count() * wide()) }, 140)
    }
    turn.current = (to) => { rest(); go(to) }
    const watch = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting }, { threshold: .4 })
    watch.observe(row)
    const timer = setInterval(() => {
      if (!seen || held || still.matches || document.hidden || Date.now() < restUntil || row.parentElement.matches(':hover, :focus-within')) return
      if (now() >= count()) jump(-count() * wide())
      go(now() + 1)
    }, stepMs)
    const events = [['scroll', onScroll], ['touchstart', touch], ['touchend', release], ['touchcancel', release], ['wheel', rest]]
    for (const [name, work] of events) row.addEventListener(name, work, { passive: true })
    return () => {
      clearInterval(timer)
      clearTimeout(settled)
      watch.disconnect()
      for (const [name, work] of events) row.removeEventListener(name, work)
    }
  }, [stepMs])
  return { track, place, turnTo: (to) => turn.current(to) }
}
