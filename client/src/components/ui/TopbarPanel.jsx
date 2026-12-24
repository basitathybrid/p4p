import { useLayoutEffect, useRef } from 'react'
import './TopbarPanel.css'

// A box that opens from a top bar button (game rooms, notifications, log out). They share
// one look, and a small arrow points at the button that opened the box.
export function TopbarPanel({ className = '', children, ...props }) {
  const ref = useRef(null)

  useLayoutEffect(() => {
    const panel = ref.current
    const button = panel.parentElement.querySelector('[aria-expanded="true"]')
    if (!button) return undefined
    const place = () => {
      const from = button.getBoundingClientRect()
      // Tablets line the box up with its button (see the CSS); phones use the screen's edge.
      panel.style.setProperty('--right', `${Math.max(12, document.documentElement.clientWidth - from.right)}px`)
      const box = panel.getBoundingClientRect()
      const x = from.left + from.width / 2 - box.left
      panel.style.setProperty('--point', `${Math.min(box.width - 26, Math.max(26, x))}px`)
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    observer.observe(button)
    window.addEventListener('resize', place)
    return () => { observer.disconnect(); window.removeEventListener('resize', place) }
  }, [])

  return (
    <div ref={ref} className={`topbar-panel ${className}`} {...props}>
      <span className="topbar-panel-arrow" aria-hidden="true" />
      {children}
    </div>
  )
}

export default TopbarPanel
