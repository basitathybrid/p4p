import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { Icon } from './Icon'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { isOn, useRoomFeatures } from '../../roomFeatures'

// Diamond Welcome Month: a supervisor picks a start and an end date, and every player is shown
// as Diamond between them. With today as the start it begins at once. Deposits made while it is on decide each player's tier when it ends.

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

// One month after a date, kept inside the month (Jan 31 -> Feb 28).
function oneMonthAfter(dateString) {
  const [year, month, day] = dateString.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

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
  const [startsOn, setStartsOn] = useState('')
  const [endsOn, setEndsOn] = useState('')
  const [confirming, setConfirming] = useState('')
  const [busy, setBusy] = useState(false)

  const apply = useCallback((data, keepDate = false) => {
    setView(data)
    if (keepDate) return
    const { settings } = data
    setStartsOn(settings.planned?.startsOn || data.today)
    setEndsOn(settings.active ? settings.endsOn : settings.planned?.endsOn || data.defaultEndsOn)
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

  const planned = view?.settings?.planned || null

  // While it is on or planned, keep the page current without a refresh.
  useEffect(() => {
    if (!active && !planned) return undefined
    const timer = window.setInterval(() => load(true), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [active, planned, load])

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

  const { settings, players, earnedCounts, today, tierUntilLabel } = view
  const firstDay = active ? today : startsOn || today
  const minDate = addDays(firstDay, 1)
  const maxDate = addDays(firstDay, 92)
  const dateChanged = active && endsOn && endsOn !== settings.endsOn
  const planChanged = planned && startsOn && endsOn && (startsOn !== planned.startsOn || endsOn !== planned.endsOn)
  const startsLater = startsOn > today
  const state = active ? 'ON' : planned ? 'PLANNED' : 'OFF'

  // A new start date moves the end date to one month later.
  function changeStart(value) {
    setStartsOn(value)
    if (value) setEndsOn(oneMonthAfter(value))
  }

  const saveDates = () => send(config.REST_API.Tiers.WelcomeStart, 'POST', { startsOn, endsOn },
    startsLater ? 'Dates saved. It starts by itself on the start date.' : 'Diamond Welcome Month is on. Players have been notified.')

  const dateFields = (
    <>
      <div className="welcome-month-field">
        <label htmlFor="welcome-month-from">Starts on</label>
        <input id="welcome-month-from" type="date" value={startsOn} min={today} max={addDays(today, 365)} onChange={(event) => changeStart(event.target.value)} />
      </div>
      <div className="welcome-month-field">
        <label htmlFor="welcome-month-to">Ends on</label>
        <input id="welcome-month-to" type="date" value={endsOn} min={minDate} max={maxDate} onChange={(event) => setEndsOn(event.target.value)} />
      </div>
    </>
  )

  return (
    <section className={`welcome-month card-light${active ? ' is-on' : ''}`} aria-labelledby="welcome-month-title">
      <div className="welcome-month-head">
        <span className="welcome-month-icon"><DiamondIcon /></span>
        <div className="welcome-month-heading">
          <h3 id="welcome-month-title">Diamond Welcome Month is {state}</h3>
          <p>
            {active
              ? `Switched on ${dayLabel(settings.startedAt)}${settings.startedBy ? ` by ${settings.startedBy}` : ''}. Every player is shown as Diamond until ${settings.endsOnLabel}.`
              : planned
                ? `It starts by itself on ${planned.startsOnLabel} and runs until the end of ${planned.endsOnLabel} (US Eastern)${planned.by ? `. Set by ${planned.by}` : ''}. Until then nothing changes for players.`
                : "Players see the tier they've earned. Switch this on to show everyone as Diamond for a month."}
          </p>
        </div>
        <span className={`welcome-month-state${active ? ' is-on' : planned ? ' is-planned' : ''}`}>{state}</span>
      </div>

      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}

      {active ? (
        <>
          <div className="welcome-month-stats has-start">
            <div className="welcome-month-stat">
              <span>Started on</span>
              <strong>{dayLabel(settings.startedAt)}</strong>
            </div>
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
            <p>Deposits made during Welcome Month decide each player&apos;s tier. They keep at least that tier until {tierUntilLabel}, then start again from $0. So far:</p>
            <ul>
              {TIERS.map((tier) => (
                <li key={tier} className={`welcome-month-tier tier-${tier.toLowerCase()}`}>
                  <span className="welcome-month-dot" aria-hidden="true" />
                  <b>{tier}</b>
                  <strong>{Number(earnedCounts[tier] || 0).toLocaleString('en-US')}</strong>
                  <small>{tier === 'Diamond' ? 'stay Diamond' : `move to ${tier}`}</small>
                </li>
              ))}
            </ul>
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
      ) : planned ? (
        <>
          <div className="welcome-month-stats">
            {dateFields}
            <div className="welcome-month-stat">
              <span>Starts in</span>
              <strong>{daysBetween(today, planned.startsOn)} {daysBetween(today, planned.startsOn) === 1 ? 'day' : 'days'}</strong>
            </div>
          </div>
          {confirming === 'cancel' ? (
            <div className="welcome-month-confirm" role="alertdialog" aria-labelledby="welcome-month-cancel-title">
              <p id="welcome-month-cancel-title"><b>Cancel this plan?</b> Diamond Welcome Month will not start on {planned.startsOnLabel}. Players are not told anything.</p>
              <div>
                <button type="button" className="welcome-month-btn is-danger" disabled={busy}
                  onClick={() => send(config.REST_API.Tiers.WelcomeStop, 'POST', null, 'Plan cancelled.')}>
                  {busy ? 'Cancelling...' : 'Yes, cancel it'}
                </button>
                <button type="button" className="welcome-month-btn" disabled={busy} onClick={() => setConfirming('')}>Back</button>
              </div>
            </div>
          ) : (
            <div className="welcome-month-actions">
              <span>{planChanged && !startsLater ? 'With today as the start date, it starts as soon as you save.' : 'Players are notified when it starts, and 3 days before it ends.'}</span>
              <div className="welcome-month-buttons">
                {planChanged && (
                  <button type="button" className="welcome-month-btn is-gold" disabled={busy} onClick={saveDates}>
                    {busy ? 'Saving...' : startsLater ? 'Save dates' : 'Save and start now'}
                  </button>
                )}
                <button type="button" className="welcome-month-btn is-danger-outline" disabled={busy} onClick={() => setConfirming('cancel')}>Cancel plan</button>
              </div>
            </div>
          )}
        </>
      ) : confirming === 'start' ? (
        <div className="welcome-month-confirm is-start" role="alertdialog" aria-labelledby="welcome-month-start-title">
          <p id="welcome-month-start-title">
            <b>Choose the dates.</b> All {players.total.toLocaleString('en-US')} players, and anyone who signs up, will be shown as Diamond from the start date to the end of the end date. If cashback is on, every deposit in that time earns the Diamond rate. Players are notified when it starts and 3 days before it ends.
          </p>
          {dateFields}
          <div>
            <button type="button" className="welcome-month-btn is-diamond" disabled={busy || !startsOn || !endsOn} onClick={saveDates}>
              {busy ? 'Saving...' : startsLater ? 'Save dates' : 'Start it now'}
            </button>
            <button type="button" className="welcome-month-btn" disabled={busy} onClick={() => { setConfirming(''); setStartsOn(today); setEndsOn(view.defaultEndsOn) }}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="welcome-month-actions">
          <span>Daily points, missions and tiers set by hand are not affected.</span>
          <button type="button" className="welcome-month-btn is-diamond" onClick={() => setConfirming('start')}>Set up Diamond Welcome Month</button>
        </div>
      )}
    </section>
  )
}
