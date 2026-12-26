import { useEffect, useState } from 'react'

// True once the page is scrolled down a little, false again when it is back at the top. The
// two limits are apart, so a finger resting near the top does not make the header flicker.
export const nextScrolled = (scrolled, y) => y > (scrolled ? 8 : 24)

export function useScrolled(enabled) {
  const [scrolled, setScrolled] = useState(() => enabled && nextScrolled(false, window.scrollY))
  useEffect(() => {
    if (!enabled) return undefined
    const update = () => setScrolled((now) => nextScrolled(now, window.scrollY))
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [enabled])
  return enabled && scrolled
}
