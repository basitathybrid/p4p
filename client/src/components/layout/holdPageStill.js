import { useEffect } from 'react'

// The boxes that open from the header. The staff menu is not here: it is part of the page and
// its last lines are reached by scrolling the page.
const BOXES = '.customer-shell .sidebar-nav.mobile-nav-open, .topbar-panel'

// The list under the finger that can move by itself, from `target` up to the open box.
export function movingList(target, box, styleOf = (element) => window.getComputedStyle(element)) {
  for (let element = target; element; element = element.parentElement) {
    if (element.scrollHeight > element.clientHeight + 1 && /auto|scroll/.test(styleOf(element).overflowY)) return element
    if (element === box) return null
  }
  return null
}

// Scrolling inside an open header box moves its own list and never the page behind it. A list
// with more to show scrolls as usual (its CSS stops it from passing the movement on); anywhere
// else in the box nothing moves. Two-finger zoom keeps working.
export function useHoldPageStill() {
  useEffect(() => {
    const hold = (event) => {
      if (!event.cancelable || event.ctrlKey || event.touches?.length > 1) return
      const box = event.target.closest?.(BOXES)
      if (box && !movingList(event.target, box)) event.preventDefault()
    }
    document.addEventListener('touchmove', hold, { passive: false })
    document.addEventListener('wheel', hold, { passive: false })
    return () => {
      document.removeEventListener('touchmove', hold)
      document.removeEventListener('wheel', hold)
    }
  }, [])
}
