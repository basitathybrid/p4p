import { useEffect, useRef, useState } from 'react'
import { pointsText } from '../../dailySpin'
import coinPicture from '../../assets/gold/points.png'
import './SpinWin.css'

const COUNT_MS = 1000
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Where each piece flies from the middle: all around, some further than others.
const flying = (count, near, step) => Array.from({ length: count }, (_, i) => {
  const angle = (((i * 360) / count + (i % 3) * 5) * Math.PI) / 180
  const far = near + (i % 4) * step
  return { '--x': `${Math.round(Math.cos(angle) * far)}px`, '--y': `${Math.round(Math.sin(angle) * far - 60)}px`, '--i': i }
})
const CONFETTI = flying(44, 150, 65)
const COINS = flying(10, 165, 38)

// Confetti and coins over the whole screen, also over the wheel's box: a popover is drawn above
// everything. Phones without popovers show it inside the box. It is never in the way of a tap.
export function SpinBurst() {
  const layer = useRef(null)
  useEffect(() => {
    const element = layer.current
    if (!element.showPopover) return undefined
    element.setAttribute('popover', 'manual')
    element.showPopover()
    return () => { if (element.isConnected) element.hidePopover() }
  }, [])
  return (
    <div ref={layer} className="win-burst" aria-hidden="true">
      {CONFETTI.map((style) => <i key={style['--i']} style={style} />)}
      {COINS.map((style) => <img key={style['--i']} src={coinPicture} alt="" style={style} />)}
    </div>
  )
}

// The prize, counting up from 0. Screen readers get the whole number at once.
export function CountedPoints({ points }) {
  const [shown, setShown] = useState(() => (still() ? points : 0))
  useEffect(() => {
    if (still()) return undefined
    let frame
    const start = performance.now()
    const step = (now) => {
      const part = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
      setShown(Math.round(points * (1 - (1 - part) ** 3)))
      if (part < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [points])
  return <strong className="win-points"><span aria-hidden="true">{pointsText(shown)}</span><span className="win-read">{pointsText(points)}</span></strong>
}
