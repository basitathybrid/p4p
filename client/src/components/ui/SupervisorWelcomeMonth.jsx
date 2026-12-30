import { staffToken } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { Icon } from './Icon'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { TierPicture } from './TierPicture'
import { MAX_LENGTH, endAfter, lengthInDays, lengthOf, shortDate } from '../../tierWelcome'

// The free tier: a master account picks Silver, Gold or Diamond, a start date and how many days or
// months. Every player gets their own days: from the start date, or from the day they are approved.
// With today as the start it begins at once. Diamond for a month is the Diamond Welcome Month: what a
// player deposits in it decides their tier for the days after it.

const TIERS = ['Diamond', 'Gold', 'Silver', 'Bronze']
const FREE_TIERS = ['Silver', 'Gold', 'Diamond']
const REFRESH_MS = 30 * 1000

function headers(json = false) {
  const token = staffToken()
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

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

// Hidden while the platform owner has the free tier switched off for this room.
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
  const [tier, setTier] = useState('Silver')
  const [amount, setAmount] = useState('1')
  const [unit, setUnit] = useState('months')
  const [confirming, setConfirming] = useState('')
  const [busy, setBusy] = useState(false)

  const apply = useCallback((data, keepDate = false) => {
    setView(data)
    if (keepDate) return
    const { settings } = data
    setStartsOn(settings.planned?.startsOn || data.today)
    setEndsOn(settings.active ? settings.endsOn : '')
    const length = settings.planned ? lengthOf(settings.planned.days) : { amount: 1, unit: 'months' }
    setAmount(String(length.amount))
    setUnit(length.unit)
    setTier(settings.planned?.tier || 'Silver')
  }, [])

  const load = useCallback(async (keepDate = false) => {
    try {
      const response = await fetch(config.REST_API.Tiers.Welcome, { headers: headers(), cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to load the free tier.')
      apply(data, keepDate)
      setError('')
    } catch (loadError) {
      setError(loadError.message || 'Unable to load the free tier.')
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
    return <section className="welcome-month card-light"><p role="status">Loading the free tier...</p></section>
  }

  const { settings, players, earnedCounts, today, periodDays } = view
  const count = /^\d+$/.test(amount) ? Number(amount) : 0
  const lengthOk = count >= 1 && count <= MAX_LENGTH[unit]
  const days = lengthOk ? lengthInDays(count, unit) : 0
  const lastDay = days && startsOn ? endAfter(startsOn, days) : ''
  const dateChanged = active && endsOn && endsOn !== settings.endsOn
  const planChanged = planned && lastDay && (startsOn !== planned.startsOn || days !== planned.days || tier !== planned.tier)
  const startsLater = startsOn > today
  const name = active ? settings.name : planned?.name || 'Free Tier'
  const are = /s$/.test(name) ? 'are' : 'is'
  // Diamond for a month starts everyone's deposits from $0, so it is said before it starts.
  const restarts = tier === 'Diamond' && days >= 28
  const state = active ? 'ON' : planned ? 'PLANNED' : 'OFF'

  const saveDates = () => send(config.REST_API.Tiers.WelcomeStart, 'POST', { tier, startsOn, days },
    startsLater ? 'Saved. It starts by itself on the start date.' : `${tier} is on. Players have been notified.`)

  const dateFields = (
    <div className="welcome-month-form">
      <fieldset className="welcome-month-tiers">
        <legend>Which tier is free?</legend>
        {FREE_TIERS.map((item) => (
          <label key={item} className={tier === item ? 'is-picked' : undefined}>
            <input type="radio" name="welcome-month-tier" value={item} checked={tier === item} onChange={() => setTier(item)} />
            <TierPicture tier={item} />{item}
          </label>
        ))}
      </fieldset>
      <div className="welcome-month-field">
        <label htmlFor="welcome-month-from">Starts on</label>
        <input id="welcome-month-from" type="date" value={startsOn} min={today} max={addDays(today, 365)} onChange={(event) => setStartsOn(event.target.value)} />
      </div>
      <div className="welcome-month-field">
        <label htmlFor="welcome-month-length">How long</label>
        <div className="welcome-month-length">
          <input id="welcome-month-length" inputMode="numeric" maxLength={2} value={amount} aria-invalid={!lengthOk} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))} />
          {['days', 'months'].map((item) => (
            <button key={item} type="button" aria-pressed={unit === item} onClick={() => setUnit(item)}>{item === 'days' ? 'Days' : 'Months'}</button>
          ))}
        </div>
      </div>
      <p className={`welcome-month-until${lengthOk ? '' : ' is-wrong'}`} role="status">
        {!lengthOk ? `Enter 1 to ${MAX_LENGTH[unit]} ${unit}.` : lastDay && <><b>{tier} for {days} {days === 1 ? 'day' : 'days'}</b> {lastDay === startsOn ? `on ${shortDate(startsOn)}, until midnight` : `from ${shortDate(startsOn)} to the end of ${shortDate(lastDay)}`} (US Eastern). New players approved by {shortDate(planned && !planChanged ? planned.endsOn : lastDay)} get their own {days === 1 ? 'day' : `${days} days`}, from the day they are approved.</>}
      </p>
      <p className="welcome-month-rule">{restarts
        ? `Everyone's deposits start from $0 on their first day. What they deposit in their ${days} days decides their tier for the next ${periodDays}.`
        : `Players who earned ${tier === 'Silver' ? 'Gold or Diamond keep it' : tier === 'Gold' ? 'Diamond keep it' : 'Diamond stay Diamond'}. Deposits count as always, and afterwards everyone goes back to the tier they earned.`}</p>
    </div>
  )

  return (
    <section className={`welcome-month card-light${active ? ' is-on' : ''}`} aria-labelledby="welcome-month-title">
      <div className="welcome-month-head">
        <TierPicture tier={active ? settings.tier : planned?.tier || tier} className="welcome-month-picture" />
        <div className="welcome-month-heading">
          <h3 id="welcome-month-title">{name} {are} {state}</h3>
          <p>
            {active
              ? `Switched on ${dayLabel(settings.startedAt)}${settings.startedBy ? ` by ${settings.startedBy}` : ''}. Each player gets their own ${settings.days === 1 ? 'day' : `${settings.days} days`} of ${settings.tier}.`
              : planned
                ? `${planned.tier} starts by itself on ${planned.startsOnLabel} (US Eastern), ${planned.days} ${planned.days === 1 ? 'day' : 'days'} for each player. New players get it until ${planned.endsOnLabel}${planned.by ? `. Set by ${planned.by}` : ''}. Until then tiers and rewards stay as they are.`
                : 'Give every player Silver, Gold or Diamond for free, for as many days or months as you choose.'}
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
              <label htmlFor="welcome-month-end">New players until</label>
              <input id="welcome-month-end" type="date" value={endsOn} min={today} max={addDays(today, 92)} onChange={(event) => setEndsOn(event.target.value)} />
              {dateChanged && (
                <button type="button" className="welcome-month-btn is-gold" disabled={busy}
                  onClick={() => send(config.REST_API.Tiers.Welcome, 'PUT', { endsOn }, 'Last day saved.')}>
                  {busy ? 'Saving...' : 'Save last day'}
                </button>
              )}
            </div>
            <div className="welcome-month-stat">
              <span>Players with free days</span>
              <strong>{players.free.toLocaleString('en-US')}</strong>
            </div>
            <div className="welcome-month-stat">
              <span>Players shown as {settings.tier} · live</span>
              <strong>{players.lifted.toLocaleString('en-US')}</strong>
              <small>+{players.joinedLastDay.toLocaleString('en-US')} joined in the last 24 hours</small>
            </div>
          </div>

          <div className="welcome-month-after">
            <h4>When a player&apos;s days are over</h4>
            <p>{settings.restarts ? `What they deposited in them decides their tier for the next ${periodDays} days. So far:` : 'They go back to the tier their deposits earned. So far:'}</p>
            <ul>
              {TIERS.map((item) => (
                <li key={item} className={`welcome-month-tier tier-${item.toLowerCase()}`}>
                  <span className="welcome-month-dot" aria-hidden="true" />
                  <b>{item}</b>
                  <strong>{Number(earnedCounts[item] || 0).toLocaleString('en-US')}</strong>
                  <small>{TIERS.indexOf(item) <= TIERS.indexOf(settings.tier) ? `stay ${item}` : `move to ${item}`}</small>
                </li>
              ))}
            </ul>
          </div>

          {confirming === 'stop' ? (
            <div className="welcome-month-confirm" role="alertdialog" aria-labelledby="welcome-month-stop-title">
              <p id="welcome-month-stop-title"><b>Switch off now?</b> Everyone&apos;s free days end. Every player moves to the tier they earned straight away and gets a notification.</p>
              <div>
                <button type="button" className="welcome-month-btn is-danger" disabled={busy}
                  onClick={() => send(config.REST_API.Tiers.WelcomeStop, 'POST', null, `${settings.name} switched off.`)}>
                  {busy ? 'Switching off...' : 'Yes, switch off'}
                </button>
                <button type="button" className="welcome-month-btn" disabled={busy} onClick={() => setConfirming('')}>Back</button>
              </div>
            </div>
          ) : (
            <div className="welcome-month-actions">
              <span>Players are told when their days end. Every change is saved in the audit log.</span>
              <button type="button" className="welcome-month-btn is-danger-outline" onClick={() => setConfirming('stop')}>Switch off now</button>
            </div>
          )}
        </>
      ) : planned ? (
        <>
          {dateFields}
          <div className="welcome-month-stats is-one">
            <div className="welcome-month-stat">
              <span>Starts in</span>
              <strong>{daysBetween(today, planned.startsOn)} {daysBetween(today, planned.startsOn) === 1 ? 'day' : 'days'}</strong>
            </div>
          </div>
          {confirming === 'cancel' ? (
            <div className="welcome-month-confirm" role="alertdialog" aria-labelledby="welcome-month-cancel-title">
              <p id="welcome-month-cancel-title"><b>Cancel this plan?</b> {planned.name} will not start on {planned.startsOnLabel}. The countdown disappears, and players get no message.</p>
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
              <span>{planChanged && !startsLater ? 'With today as the start date, it starts as soon as you save.' : 'Players and the sign-up page see a countdown now. Players are notified when it starts and when it ends.'}</span>
              <div className="welcome-month-buttons">
                {planChanged && (
                  <button type="button" className="welcome-month-btn is-gold" disabled={busy} onClick={saveDates}>
                    {busy ? 'Saving...' : startsLater ? 'Save changes' : 'Save and start now'}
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
            <b>Choose the tier and how long.</b> It is for all {players.total.toLocaleString('en-US')} players and anyone who signs up. They get what that tier gets: its cashback, its birthday reward, and no $25 Bronze limit.
          </p>
          {dateFields}
          <div>
            <button type="button" className="welcome-month-btn is-diamond" disabled={busy || !lastDay} onClick={saveDates}>
              {busy ? 'Saving...' : startsLater ? 'Save the plan' : 'Start it now'}
            </button>
            <button type="button" className="welcome-month-btn" disabled={busy} onClick={() => { setConfirming(''); apply(view) }}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="welcome-month-actions">
          <span>Daily points, missions and tiers set by hand are not affected.</span>
          <button type="button" className="welcome-month-btn is-diamond" onClick={() => setConfirming('start')}>Set up a free tier</button>
        </div>
      )}
    </section>
  )
}
