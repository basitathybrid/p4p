import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import config from '../../config'
import { REQUESTS, strikeWarning } from '../../strikeTimes'
import { staffToken } from '../../staffRole'
import { Icon } from './Icon'
import './StrikeWarning.css'

// On every page of a supervisor: a request has waited 7 minutes, and at 10 there is a strike. Asking also tells the
// server that this supervisor is there, so it goes on while the page is behind another window.
const ASK_MS = 30000
const ASK_LATE_MS = 8000 // While the countdown shows: it goes soon after somebody has done the request.

export function StrikeWarning() {
  const { pathname } = useLocation()
  const [found, setFound] = useState({ limit: 0, items: [] })
  const [now, setNow] = useState(() => Date.now())
  const waiting = found.items.length > 0
  const warning = strikeWarning(found.items, found.limit, now)
  const late = Boolean(warning)

  useEffect(() => {
    let gone = false
    async function ask() {
      try {
        const response = await fetch(`${config.REST_API.SupervisorStrikes}/waiting`, { cache: 'no-store', headers: { Authorization: `Bearer ${staffToken()}` } })
        if (!response.ok) return
        const data = await response.json()
        const at = Date.now()
        if (gone) return
        setNow(at)
        setFound({ limit: data.limit, items: data.waiting.map((item) => ({ ...item, since: at - item.seconds * 1000 })) })
      } catch {
        // No connection: the next time will tell.
      }
    }
    ask()
    const timer = setInterval(ask, late ? ASK_LATE_MS : ASK_MS)
    return () => { gone = true; clearInterval(timer) }
  }, [late, pathname])
  useEffect(() => {
    if (!waiting) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [waiting])

  if (!warning) return null
  const { item, secondsLeft, others } = warning
  const { waiting: words, to } = REQUESTS[item.kind]
  return (
    <div className="strike-warning">
      <Icon name="clock" />
      <p><b role="status">{words}</b><span>Strike in <time>{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</time>{item.room && ` · ${item.room}`}{others > 0 && ` · ${others} more`}</span></p>
      <Link to={item.helpId ? `${to}?help=${item.helpId}` : to}>Open</Link>
    </div>
  )
}
