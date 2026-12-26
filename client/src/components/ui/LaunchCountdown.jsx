import { useEffect, useRef, useState } from 'react'
import { timeUntil } from '../../tierWelcome'

const RAYS = Array.from({ length: 12 }, (_, i) => i * 30)

function Firework() {
  return (
    <svg className="launch-firework" viewBox="-20 -20 40 40" aria-hidden="true" focusable="false">
      {RAYS.map((angle) => (
        <g key={angle} transform={`rotate(${angle})`}>
          <path d="M0-5V-13" /><circle cy="-17" r="1.3" />
        </g>
      ))}
    </svg>
  )
}

// The New Year's launch countdown. onEnd is called once, when the time has come.
export function LaunchCountdown({ at, onEnd }) {
  const [now, setNow] = useState(() => Date.now())
  const left = timeUntil(at, now)
  const over = !left
  const end = useRef(onEnd)
  end.current = onEnd

  useEffect(() => {
    if (over) { end.current(); return undefined }
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [over])

  if (over) return null
  const parts = [['Days', left.days], ['Hrs', left.hours], ['Min', left.minutes], ['Sec', left.seconds]]
  return (
    <section className="launch-countdown" aria-label="New Year's launch countdown">
      <div className="launch-head">
        <Firework />
        <h2>New Year’s<small>Launch countdown</small></h2>
        <Firework />
      </div>
      <div className="launch-time" role="timer" aria-label={`${left.days} days and ${left.hours} hours left`}>
        {parts.map(([unit, value]) => <span key={unit} aria-hidden="true"><b>{String(value).padStart(2, '0')}</b>{unit}</span>)}
      </div>
    </section>
  )
}
