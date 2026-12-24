import { useCallback, useEffect, useState } from 'react'
import { endsWithMonth } from '../../tierWelcome'
import config from '../../config'
import { Icon } from './Icon'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { isOn, useRoomFeatures } from '../../roomFeatures'

// Diamond Welcome Month: a supervisor switches it on and every player is shown as Diamond
// until the end date. Real tiers keep being counted, and players move to them when it ends.

const TIERS = ['Diamond', 'Gold', 'Silver', 'Bronze']
const REFRESH_MS = 30 * 1000

function headers(json = false) {
  const token = localStorage.getItem('p4p_supervisor_token')
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}) }
}

function dayLabel(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: EASTERN_TIME_ZONE })
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function DiamondIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h12l4 6-10 12L2 9z" /><path d="M2 9h20M12 21 8 9l4-6 4 6z" />
    </svg>
  )
}

// Hidden while the platform owner has the Diamond Welcome Month switched off for this room.
export function SupervisorWelcomeMonth() {
  const { features } = useRoomFeatures('supervisor')
  return isOn(features, 'welcome_month') ? <WelcomeMonthPanel /> : null
}

function WelcomeMonthPanel() {
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [endsOn, setEndsOn] = useState('')
  const [confirming, setConfirming] = useState('')
  const [busy, setBusy] = useState(false)

  const apply = useCallback((data, keepDate = false) => {
    setView(data)
    if (!keepDate) setEndsOn(data.settings.active ? data.settings.endsOn : data.defaultEndsOn)
  }, [])

  const load = useCallback(async (keepDate = false) => {
    try {
      const response = await fetch(config.REST_API.Tiers.Welcome, { headers: headers(), cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to load Diamond Welcome Month.')
      apply(data, keepDate)
      setError('')
    } catch (loadError) {
      setError(loadError.message || 'Unable to load Diamond Welcome Month.')
    }
  }, [apply])

  useEffect(() => { load() }, [load])

  const active = Boolean(view?.settings?.active)

  // While it is on, keep the player numbers current without a page refresh.
  useEffect(() => {
    if (!active) return undefined
    const timer = window.setInterval(() => load(true), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [active, load])

  async function send(url, method, body, successMessage) {
    setBusy(true)
    setStatus({ type: '', message: '' })
    try {
      const response = await fetch(url, { method, headers: headers(Boolean(body)), body: body ? JSON.stringify(body) : undefined })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Something went wrong. Please try again.')
      apply(data)
      setConfirming('')
      setStatus({ type: 'success', message: successMessage })
      notifyAuditLogUpdated()
    } catch (sendError) {
      setStatus({ type: 'error', message: sendError.message })
    } finally {
      setBusy(false)
    }
  }

  if (error && !view) {
    return <section className="welcome-month card-light"><div className="status-banner error" role="alert">{error}</div></section>
  }
  if (!view) {
    return <section className="welcome-month card-light"><p role="status">Loading Diamond Welcome Month...</p></section>
  }

  const { settings, players, earnedCounts, today } = view
  const minDate = addDays(today, 1)
  const maxDate = addDays(today, 92)
  const dateChanged = active && endsOn && endsOn !== settings.endsOn

  return (
    <section className={`welcome-month card-light${active ? ' is-on' : ''}`} aria-labelledby="welcome-month-title">
      <div className="welcome-month-head">
        <span className="welcome-month-icon"><DiamondIcon /></span>
        <div className="welcome-month-heading">
          <h3 id="welcome-month-title">Diamond Welcome Month is {active ? 'ON' : 'OFF'}</h3>
          <p>
            {active
              ? `Switched on ${dayLabel(settings.startedAt)}${settings.startedBy ? ` by ${settings.startedBy}` : ''}. Every player is shown as Diamond until ${settings.endsOnLabel}.`
              : "Players see the tier they've earned. Switch this on to show everyone as Diamond for a month."}
          </p>
        </div>
        <span className={`welcome-month-state${active ? ' is-on' : ''}`}>{active ? 'ON' : 'OFF'}</span>
      </div>

      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}

      {active ? (
        <>
          <div className="welcome-month-stats">
            <div className="welcome-month-field">
              <label htmlFor="welcome-month-end">Ends on</label>
              <input id="welcome-month-end" type="date" value={endsOn} min={minDate} max={maxDate} onChange={(event) => setEndsOn(event.target.value)} />
              {dateChanged && (
                <button type="button" className="welcome-month-btn is-gold" disabled={busy}
                  onClick={() => send(config.REST_API.Tiers.Welcome, 'PUT', { endsOn }, 'End date saved.')}>
                  {busy ? 'Saving...' : 'Save end date'}
                </button>
              )}
            </div>
            <div className="welcome-month-stat">
              <span>Time left</span>
              <strong>{settings.daysLeft} {settings.daysLeft === 1 ? 'day' : 'days'}</strong>
            </div>
            <div className="welcome-month-stat">
              <span>Players shown as Diamond · live</span>
              <strong>{players.shownAsDiamond.toLocaleString('en-US')}</strong>
              <small>+{players.joinedLastDay.toLocaleString('en-US')} joined in the last 24 hours</small>
            </div>
          </div>

          <div className="welcome-month-after">
            <h4>What happens on {settings.endsOnLabel}</h4>
            {endsWithMonth(settings.endsOn) ? (
              <p>A new month starts the next day, so every player begins at Bronze and climbs from there.</p>
            ) : <><p>Based on this month&apos;s deposits so far. These numbers change as players deposit.</p>
            <ul>
              {TIERS.map((tier) => (
                <li key={tier} className={`welcome-month-tier tier-${tier.toLowerCase()}`}>
                  <span className="welcome-month-dot" aria-hidden="true" />
                  <b>{tier}</b>
                  <strong>{Number(earnedCounts[tier] || 0).toLocaleString('en-US')}</strong>
                  <small>{tier === 'Diamond' ? 'stay Diamond' : `move to ${tier}`}</small>
                </li>
              ))}
            </ul></>}
          </div>

          {confirming === 'stop' ? (
            <div className="welcome-month-confirm" role="alertdialog" aria-labelledby="welcome-month-stop-title">
              <p id="welcome-month-stop-title"><b>Switch off now?</b> Every player moves to the tier they earned straight away and gets a notification.</p>
              <div>
                <button type="button" className="welcome-month-btn is-danger" disabled={busy}
                  onClick={() => send(config.REST_API.Tiers.WelcomeStop, 'POST', null, 'Diamond Welcome Month switched off.')}>
                  {busy ? 'Switching off...' : 'Yes, switch off'}
                </button>
                <button type="button" className="welcome-month-btn" disabled={busy} onClick={() => setConfirming('')}>Back</button>
              </div>
            </div>
          ) : (
            <div className="welcome-month-actions">
              <span>Players get a reminder 3 days before it ends. Every change is saved in the audit log.</span>
              <button type="button" className="welcome-month-btn is-danger-outline" onClick={() => setConfirming('stop')}>Switch off now</button>
            </div>
          )}
        </>
      ) : confirming === 'start' ? (
        <div className="welcome-month-confirm is-start" role="alertdialog" aria-labelledby="welcome-month-start-title">
          <p id="welcome-month-start-title">
            <b>Start the Diamond Welcome Month?</b> All {players.total.toLocaleString('en-US')} players, and anyone who signs up, will be shown as Diamond until the end date. Players are notified now and 3 days before it ends.
          </p>
          <div className="welcome-month-field">
            <label htmlFor="welcome-month-start-end">Ends on (one month from today)</label>
            <input id="welcome-month-start-end" type="date" value={endsOn} min={minDate} max={maxDate} onChange={(event) => setEndsOn(event.target.value)} />
          </div>
          <div>
            <button type="button" className="welcome-month-btn is-diamond" disabled={busy || !endsOn}
              onClick={() => send(config.REST_API.Tiers.WelcomeStart, 'POST', { endsOn }, 'Diamond Welcome Month is on. Players have been notified.')}>
              {busy ? 'Starting...' : 'Yes, start it'}
            </button>
            <button type="button" className="welcome-month-btn" disabled={busy} onClick={() => { setConfirming(''); setEndsOn(view.defaultEndsOn) }}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="welcome-month-actions">
          <span>Daily points, missions and tiers set by hand are not affected.</span>
          <button type="button" className="welcome-month-btn is-diamond" onClick={() => setConfirming('start')}>Start Diamond Welcome Month</button>
        </div>
      )}
    </section>
  )
}
