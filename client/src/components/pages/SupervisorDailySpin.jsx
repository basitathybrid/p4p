import { staffToken } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { chanceTotal, draftProblem, fromDraft, pointsText, spinCost, toDraft } from '../../dailySpin'
import { formatMoney, formatPoints } from '../../promos'
import { AppLayout } from '../layout/AppLayout'
import { StaffTitle, TilePicture } from '../ui/PageTitle'
import { SettingSuggestions } from '../ui/SettingSuggestions'
import './GameCredit.css'
import './Promos.css'
import './SupervisorDailySpin.css'
import { MasterOnly } from '../ui/MasterOnly'

const API = config.REST_API.DailySpin

async function request(url, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${staffToken()}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const digits = (text, max) => text.replace(/\D/g, '').slice(0, max)
const formatDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })

function SpinSettings({ data, onSaved }) {
  const [draft, setDraft] = useState(() => toDraft(data))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const problem = draftProblem(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(data))
  const switching = draft.enabled !== data.enabled
  const worth = (points) => formatMoney(Math.round((Number(points) / data.pointsPerDollar) * 100) / 100)
  const change = (changes) => { setStatus(''); setError(''); setDraft((current) => ({ ...current, ...changes })) }
  const changePrize = (index, changes) => change({ prizes: draft.prizes.map((prize, i) => (i === index ? { ...prize, ...changes } : prize)) })
  const today = data.days.find((row) => row.day === data.today)
  const cost = problem ? null : spinCost(draft)

  const save = async (event) => {
    event.preventDefault()
    if (problem || !dirty || saving) return
    setSaving(true)
    setError('')
    try {
      const saved = await request(API.Settings, { method: 'PUT', body: JSON.stringify(fromDraft(draft)) })
      await onSaved()
      setDraft(toDraft(saved))
      setStatus(!switching ? 'Saved. The next spin follows the new settings.' : saved.enabled ? 'Switched on. Players see the wheel now.' : 'Switched off. Players no longer see the wheel.')
      notifyAuditLogUpdated()
    } catch (problem_) {
      setError(problem_.message)
    } finally {
      setSaving(false)
    }
  }

  let live = 'Switched off. Hidden from players.'
  if (data.enabled) live = `On. Today: ${formatPoints(today?.points || 0)} of ${formatPoints(data.rules.dailyPoints)} points given`
  if (switching) live = draft.enabled ? 'Not live yet. Press Switch on to start it.' : 'Still live. Press Switch off to stop it.'

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card">
      <div className="pm-head">
        <TilePicture name="spin" className="is-row" />
        <div><h2>The wheel</h2><p className={switching ? 'is-waiting' : data.enabled ? 'is-on' : undefined}>{live}</p></div>
      </div>
      <p className="pm-about">Every approved player can spin once a day. The wheel opens by itself when they sign in.</p>
      <MasterOnly><form onSubmit={save} noValidate>
        <label className="gc-toggle">
          <input type="checkbox" checked={draft.enabled} onChange={(event) => change({ enabled: event.target.checked })} />
          <span aria-hidden="true" />
          <em>{draft.enabled ? 'On' : 'Off'}</em>
        </label>
        <SettingSuggestions kind="spin" draft={draft} onChoose={change} />
        <div className="pm-fields">
          <label className="pm-field">
            <b>Points to give away a day</b>
            <span className="gc-money"><input inputMode="numeric" value={draft.dailyPoints} onChange={(event) => change({ dailyPoints: digits(event.target.value, 8) })} /></span>
            <small>For all players together. Worth {worth(draft.dailyPoints)}.</small>
          </label>
        </div>
        <fieldset className="pm-choice sp-prizes">
          <legend>Prizes on the wheel</legend>
          <div className="sp-row sp-names" aria-hidden="true"><span /><span>Points</span><span>Chance</span><span>Worth</span></div>
          {draft.prizes.map((prize, index) => (
            <div className="sp-row" key={index}>
              <span>{index + 1}</span>
              <span className="gc-money"><input inputMode="numeric" aria-label={`Points of prize ${index + 1}`} value={prize.points} onChange={(event) => changePrize(index, { points: digits(event.target.value, 7) })} /></span>
              <span className="gc-money"><input inputMode="numeric" aria-label={`Chance of prize ${index + 1} in percent`} value={prize.chance} onChange={(event) => changePrize(index, { chance: digits(event.target.value, 3) })} /><span>%</span></span>
              <span>{worth(prize.points)}</span>
            </div>
          ))}
          <small className={chanceTotal(draft) === 100 ? undefined : 'sp-wrong'}>Chances together: {chanceTotal(draft)}%</small>
        </fieldset>
        {cost && <p className="pm-cost">An average spin gives about {pointsText(cost.average)}, so {formatPoints(Number(draft.dailyPoints))} points are enough for about {formatPoints(cost.players)} {cost.players === 1 ? 'player' : 'players'} a day. When they are gone, players see “Come back tomorrow”.</p>}
        {problem && <p className="gc-error" role="alert">{problem}</p>}
        {status && <div className="status-banner success" role="status">{status}</div>}
        {error && <p className="gc-error" role="alert">{error}</p>}
        <div className="pm-actions">
          <button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : !switching ? 'Save changes' : draft.enabled ? 'Switch on' : 'Switch off'}</button>
          {switching && <button type="button" className="gc-secondary" disabled={saving} onClick={() => change({ enabled: data.enabled })}>Cancel</button>}
        </div>
        {data.updatedBy && <p className="gc-muted gc-small">Last changed by {data.updatedBy}</p>}
      </form></MasterOnly>
    </section>
  )
}

function SpinResults({ data }) {
  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card">
      <div className="pm-head"><TilePicture name="points" className="is-row" /><div><h2>Spins</h2><p>Days are US Eastern</p></div></div>
      <h3 className="sp-heading">Last 14 days</h3>
      {data.days.length === 0 ? <p className="gc-muted">No spins yet.</p> : (
        <ul className="sp-list">
          {data.days.map((row) => <li key={row.day}><span>{row.day === data.today ? 'Today' : formatDay(row.day)}</span><span>{formatPoints(row.players)} {row.players === 1 ? 'player' : 'players'}</span><b>{pointsText(row.points)}</b></li>)}
        </ul>
      )}
      <h3 className="sp-heading">Today&apos;s winners</h3>
      {data.spins.length === 0 ? <p className="gc-muted">Nobody has spun today.</p> : (
        <ul className="sp-list is-players">
          {data.spins.map((row) => <li key={row.id}><span>{row.name}<small>{row.phone}</small></span><b>+{pointsText(row.points)}</b></li>)}
        </ul>
      )}
    </section>
  )
}

export function SupervisorDailySpinPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => request(API.Manage).then((result) => { setData(result); setError('') }).catch((problem) => setError(problem.message)), [])
  useEffect(() => {
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, 60000)
    return () => clearInterval(timer)
  }, [load])
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="spin">Daily Spin</StaffTitle></div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {data ? <div className="pm-grid"><SpinSettings data={data} onSaved={load} /><SpinResults data={data} /></div> : !error && <p className="gc-muted">Loading…</p>}
    </AppLayout>
  )
}
