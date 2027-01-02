import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import './AwayNote.css'

// The weekend nights without requests (server/requestHours.js): `hours` is { from, until, message } of this night or
// the next one, or null. True while we are in it, also when the page stays open past 10 PM or 10 AM.
export function useAway(hours) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!hours) return undefined
    const timer = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [hours])
  return Boolean(hours) && now >= Date.parse(hours.from) && now < Date.parse(hours.until)
}

// "Saturday 10 AM", for a button that cannot be used now.
export const backAt = (hours) => `${new Date(hours.until).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/New_York' })} 10 AM`

export function AwayNote({ hours }) {
  return (
    <section className="away-note" role="status">
      <span className="away-moon"><Icon name="moon" /></span>
      <div><b>We’re away right now</b><p>{hours.message}</p></div>
    </section>
  )
}
