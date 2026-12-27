import { useEffect, useRef, useState } from 'react'
import { pointsText } from '../../dailySpin'
import coinPicture from '../../assets/gold/points.png'
import { Popup } from './Popup'
import './SpinWinPopup.css'

const COUNT_MS = 900
const STAY_MS = 5000 // long enough to read; then today's missions come by themselves

// Where each piece flies from the middle: all around, some further than others.
const flying = (count, near, step) => Array.from({ length: count }, (_, i) => {
  const angle = (i * 360) / count + (i % 3) * 5
  const far = near + (i % 4) * step
  return { '--x': `${Math.round(Math.cos((angle * Math.PI) / 180) * far)}px`, '--y': `${Math.round(Math.sin((angle * Math.PI) / 180) * far - 60)}px`, '--i': i }
})
const CONFETTI = flying(44, 150, 65)
const COINS = flying(9, 165, 38)

function useCountUp(points) {
  const [shown, setShown] = useState(() => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? points : 0))
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    let frame
    const start = performance.now() + 250
    const step = (now) => {
      const part = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
      setShown(Math.round(points * (1 - (1 - part) ** 3)))
      if (part < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [points])
  return shown
}

// The celebration after the wheel has stopped. With missions to show next (`next`) it closes by
// itself after a while; the player can also tap.
export function SpinWinPopup({ points, pointsPerDollar, next, onClose }) {
  const button = useRef(null)
  const shown = useCountUp(points)
  const worth = points / pointsPerDollar
  const close = () => button.current?.closest('dialog').querySelector('.popup-close').click()
  useEffect(() => {
    if (!next) return undefined
    const timer = setTimeout(close, STAY_MS)
    return () => clearTimeout(timer)
  }, [next])

  return (
    <Popup className="win-popup" labelledBy="win-title" describedBy="win-text" onClose={onClose}>
      <div className="win-burst" aria-hidden="true">
        {CONFETTI.map((style) => <i key={style['--i']} style={style} />)}
        {COINS.map((style) => <img key={style['--i']} src={coinPicture} alt="" style={style} />)}
      </div>
      <div className="win-coin" aria-hidden="true"><i /><img src={coinPicture} alt="" /></div>
      <h2 id="win-title"><span>Congratulations!</span></h2>
      <div id="win-text">
        <p>You won</p>
        <strong className="win-points"><span aria-hidden="true">{pointsText(shown)}</span><span className="win-read">{pointsText(points)}</span></strong>
        <p>{worth >= 0.01 && `Worth $${worth.toFixed(2)}. `}Added to your points.</p>
      </div>
      <button ref={button} type="button" className="spin-button" onClick={close}>{next ? 'See my missions' : 'Great!'}</button>
    </Popup>
  )
}
