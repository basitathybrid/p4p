import { useRef } from 'react'

// A clear sideways swipe to the left: long enough, almost level and quick.
export const isSwipeLeft = (from, to) => {
  const across = from.x - to.x
  return across >= 90 && Math.abs(to.y - from.y) <= across / 3 && to.at - from.at <= 700
}

// Not where a finger moving sideways already does something: banners, rows of tiles, tables,
// forms, games.
function movesSideways(target, page) {
  if (target.closest('input, textarea, select, form, iframe, [role="dialog"], [contenteditable="true"]')) return true
  for (let node = target; node && node !== page; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(node).overflowX)) return true
  }
  return false
}

// Touch handlers for a page: calls `onSwipe` after a swipe to the left.
export function useSwipeLeft(onSwipe) {
  const start = useRef(null)
  const point = (touch, at) => ({ x: touch.clientX, y: touch.clientY, at })
  if (!onSwipe) return {}
  return {
    onTouchStart: (event) => {
      const page = event.currentTarget
      start.current = event.touches.length === 1 && page.contains(event.target) && !movesSideways(event.target, page)
        ? point(event.touches[0], event.timeStamp) : null
    },
    onTouchCancel: () => { start.current = null },
    onTouchEnd: (event) => {
      const from = start.current
      start.current = null
      if (from && isSwipeLeft(from, point(event.changedTouches[0], event.timeStamp))) onSwipe()
    },
  }
}
