import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { shortDate, timeUntil, welcomeTier } from '../../tierWelcome'
import { tierPicture } from './TierPicture'
import { useBefore } from '../../liveliness'
import './DiamondCountdown.css'

const CHECK_AGAIN_MS = 20000

// Turns over like a flip clock when it changes: the old top half falls away over the new one,
// then the new bottom half comes down over the old one.
function FlipNumber({ value }) {
  const before = useBefore(value)
  if (before === null) return <b className="flip-number">{value}</b>
  return (
    <b className="flip-number" key={value}>
      <i className="is-size">{value}</i>
      <i className="is-new-top">{value}</i>
      <i className="is-old-bottom">{before}</i>
      <i className="is-old-top">{before}</i>
      <i className="is-new-bottom">{value}</i>
    </b>
  )
}

// Counts down to a planned free tier, such as the Diamond Welcome Month. `steps` is what an approved player can still
// set up; `onStart` is called when the time comes, and again until the month is on.
export function DiamondCountdown({ planned, title, note = '', steps = null, onStart }) {
  const [now, setNow] = useState(() => Date.now())
  const left = timeUntil(planned.startsAt, now)
  const started = !left
  const start = useRef(onStart)
  start.current = onStart

  useEffect(() => {
    if (started) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [started, planned.startsAt])

  useEffect(() => {
    if (!started || !start.current) return undefined
    const timer = setInterval(() => start.current?.(), CHECK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [started])

  if (started && !onStart) return null
  const name = planned.name || 'Diamond Welcome Month'
  const parts = left ? [['days', left.days], ['hours', left.hours], ['min', left.minutes], ['sec', left.seconds]] : []
  const todo = steps ? steps.filter((step) => !step.done) : []

  return (
    <section className="diamond-countdown" aria-label={`Countdown to ${name}`}>
      <div className="dc-head">
        <img src={tierPicture(welcomeTier(planned))} alt="" />
        <div>
          <h2>{started ? `${welcomeTier(planned)} is starting` : title}</h2>
          <p>{started ? 'One moment…' : <>{name} · <span className="dc-dates">{shortDate(planned.startsOn)}{planned.endsOn !== planned.startsOn && ` to ${shortDate(planned.endsOn)}`}</span></>}</p>
        </div>
      </div>
      {left && (
        <div className="dc-time" role="timer" aria-label={`${left.days} days and ${left.hours} hours left`}>
          {parts.map(([unit, value]) => <span key={unit} aria-hidden="true"><FlipNumber value={value} />{unit}</span>)}
        </div>
      )}
      {planned.offers?.length > 0 && (
        <ul className="dc-offers">{planned.offers.map((offer) => <li key={offer}><Icon name="star" /> {offer}</li>)}</ul>
      )}
      {note && <p className="dc-note">{note}</p>}
      {steps && (todo.length === 0 ? (
        <p className="dc-ready"><Icon name="check" /> Your account is ready</p>
      ) : (
        <div className="dc-setup">
          <div className="dc-setup-head"><span>Get your account ready</span><b>{steps.length - todo.length} of {steps.length}</b></div>
          <ul>
            {steps.map((step) => (
              <li key={step.key} className={step.done ? 'is-done' : undefined}>
                {step.done
                  ? <span><i><Icon name="check" /></i>{step.label}</span>
                  : <Link to={step.to}><i />{step.label}<Icon name="chevron" className="dc-go" /></Link>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
