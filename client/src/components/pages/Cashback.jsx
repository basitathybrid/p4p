import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { TIERS, cashbackNote, cashbackSince, dayName, depositStatus, draftProblem, formatCashback, formatDeposits, fromDraft, isRunning, rateText, shortDate, toDraft, waitingText } from '../../cashback'
import { CASHBACK_CHANGED_EVENT } from '../../cashbackWaiting'
import { recallCustomerData, rememberCustomerData } from '../../customerCache'
import { useRoomFeatures } from '../../roomFeatures'
import { AppLayout } from '../layout/AppLayout'
import { TierBadge } from '../ui/Icon'
import './GameCredit.css'
import './Referrals.css'
import './Cashback.css'

const API = config.REST_API.Cashback

async function requestJson(url, role, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${localStorage.getItem(`p4p_${role}_token`)}`,
    },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const shortDay = (value) => new Date(value).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })

// ===================== Player =====================

export function useMyCashback(enabled = true) {
  const [data, setData] = useState(() => (enabled ? recallCustomerData('cashback') : null))
  const [error, setError] = useState('')
  useEffect(() => {
    if (!enabled) return undefined
    let active = true
    requestJson(API.Me, 'customer')
      .then((result) => { rememberCustomerData('cashback', result); if (active) { setData(result); setError('') } })
      .catch((problem) => { if (active) setError(problem.message) })
    return () => { active = false }
  }, [enabled])
  return { data: enabled ? data : null, error, setData }
}

// The box on the player's home page. Shows nothing until cashback is running in their room.
export function CashbackHomeCard() {
  const { features } = useRoomFeatures('customer')
  const { data } = useMyCashback(features.cashback === true)
  if (!data) return null
  const waiting = waitingText(data.due)
  if (!data.enabled && !waiting) return null
  return (
    <Link to="/customer/cashback" className="cb-home">
      <span className="cb-home-head"><b>{data.enabled ? cashbackSince(data.current) : 'Cashback'}</b><span>See details →</span></span>
      {data.enabled && <strong>{formatCashback(data.current.amount)}</strong>}
      {data.enabled && <span className="cb-home-note">{cashbackNote(data.current)}</span>}
      {waiting && <span className="cb-home-note cb-waiting">{waiting}</span>}
    </Link>
  )
}

function GameChoice({ data, onSaved }) {
  const [game, setGame] = useState(data.game?.name || '')
  const [username, setUsername] = useState(data.game?.username || '')
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState({ tone: '', text: '' })
  const dirty = game !== (data.game?.name || '') || username.trim() !== (data.game?.username || '')

  const save = async (event) => {
    event.preventDefault()
    setSaving(true)
    setStatus({ tone: '', text: '' })
    try {
      const result = await requestJson(API.Game, 'customer', { method: 'PUT', body: JSON.stringify({ game, username }) })
      setUsername(result.game.username)
      onSaved(result.game)
      setStatus({ tone: 'success', text: 'Saved.' })
    } catch (problem) {
      setStatus({ tone: 'error', text: problem.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="ref-card cb-game" onSubmit={save}>
      <h2>Load my cashback into</h2>
      <div className="cb-game-fields">
        <label><span>Game</span>
          <select value={game} onChange={(event) => setGame(event.target.value)} required>
            <option value="" disabled>Choose a game</option>
            {data.games.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label><span>Your username in that game</span>
          <input value={username} maxLength={100} autoComplete="off" onChange={(event) => setUsername(event.target.value)} required />
        </label>
        <button type="submit" className="gc-primary" disabled={!dirty || saving || !game || !username.trim()}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
      {status.text && <p className={status.tone === 'error' ? 'gc-error' : 'cb-ok'} role={status.tone === 'error' ? 'alert' : 'status'}>{status.text}</p>}
    </form>
  )
}

function PlayerCashback() {
  const { data, error, setData } = useMyCashback()
  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  const { current, deposits } = data
  const waiting = waitingText(data.due)

  return (
    <div className="ref-page">
      <section className="ref-hero cb-hero">
        {current ? (
          <div>
            <h2>{formatCashback(current.amount)}{current.since ? ` since ${dayName(current.since)}` : ' cashback so far'}</h2>
            <p>{cashbackNote(current)}</p>
            {waiting && <p className="cb-waiting">{waiting}</p>}
          </div>
        ) : <div><h2>Cashback is not running right now</h2>{waiting && <p className="cb-waiting">{waiting}</p>}</div>}
      </section>
      {data.takenBack > 0 && <p className="ref-card cb-taken">A deposit was refunded after its cashback was loaded. {formatCashback(data.takenBack)} will come off your next cashback.</p>}

      <div className="cb-columns">
        <div className="cb-column">
          <section className="ref-card">
            <h2>Your cashback</h2>
            {deposits.length === 0 ? <p className="gc-muted">Each deposit and its cashback show here.</p> : (
              <ul className="ref-list">
                {deposits.map((row, index) => {
                  const status = depositStatus(row)
                  return (
                    <li key={index}>
                      <div><b>{formatDeposits(row.deposit)} deposit</b><small>{shortDate(row.day, deposits[0].day)} · {rateText(row)}</small></div>
                      <div className="cb-row-right"><b>{formatCashback(row.cashback)}</b><small className={`is-${status.tone}`}>{status.text}</small></div>
                    </li>
                  )
                })}
              </ul>
            )}
            <p className="gc-muted gc-small">Deposits count after fees.</p>
          </section>
        </div>
        <div className="cb-column">
          {current && (
            <section className="ref-card">
              <h2>What each tier earns</h2>
              <ul className="cb-rates">
                {current.steps.map((step, index) => (
                  <li key={step.tier} className={step.tier === current.tier && current.counting ? 'is-mine' : ''}><TierBadge label={step.tier} /><b>{step.rate}%</b><small>{index === 0 ? 'From your first $1' : `From ${formatDeposits(step.minimum)}`}</small></li>
                ))}
              </ul>
              <p className="gc-muted gc-small">{current.welcomeUntil ? `Welcome Month: every deposit earns ${current.rateNow}% until ${dayName(current.welcomeUntil)}. After that your rate follows the tier your deposits earned.` : current.endsOn ? `Your ${current.days} days end on ${dayName(current.endsOn)}. Then deposits start again from $0.` : `Your ${current.days} days start with a deposit. After them you start again from $0.`}{' '}When a deposit takes you into a higher tier, the part above that line earns the higher rate.</p>
            </section>
          )}
          <GameChoice data={data} onSaved={(game) => setData((now) => { const next = { ...now, game }; rememberCustomerData('cashback', next); return next })} />
        </div>
      </div>
    </div>
  )
}

export function CustomerCashbackPage() {
  return (
    <AppLayout route="customer">
      <div className="page-header compact"><h1>Cashback</h1></div>
      <PlayerCashback />
    </AppLayout>
  )
}

// ===================== Supervisor =====================

// A second press to confirm, so a slip of the finger changes nothing.
function ConfirmButton({ className, label, confirmLabel, confirmClass, busy, onConfirm }) {
  const [asking, setAsking] = useState(false)
  if (!asking) return <button type="button" className={className} disabled={busy} onClick={() => setAsking(true)}>{label}</button>
  return (
    <span className="ref-confirm">
      <button type="button" className={`gc-btn ${confirmClass}`} disabled={busy} onClick={() => { setAsking(false); onConfirm() }}>{confirmLabel}</button>
      <button type="button" className="gc-btn" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
    </span>
  )
}

const LoadInto = ({ row }) => (row.game ? <>{row.game}<small>{row.gameUsername}</small></> : <span className="ref-flag">Not chosen yet</span>)

function ToLoad({ data, busy, onPay, onRefresh }) {
  const { players, settings, earnsFrom, today } = data
  return (
    <>
      <div className="ref-head">
        <p className="gc-muted cb-lead">Load each amount into the player&apos;s game account, then mark it as loaded. The player gets a message.</p>
        {/* Not by itself: an amount must not change between loading it and marking it. */}
        <button type="button" className="gc-btn" disabled={busy} onClick={onRefresh}>Refresh</button>
      </div>
      <dl className="cb-totals">
        <div className="is-due"><dt>To load</dt><dd>{formatCashback(data.due)}</dd></div>
        <div><dt>Players</dt><dd>{players.length}</dd></div>
      </dl>
      {players.length === 0 ? (
        <p className="gc-muted">{!settings.enabled ? 'Cashback is off. Switch it on under Settings.' : earnsFrom > today ? `Cashback starts on ${dayName(earnsFrom)}.` : 'Nothing to load right now.'}</p>
      ) : (
        <table className="data-table gc-table cb-payouts">
          <thead><tr><th>Player</th><th>Load into</th><th>From deposits</th><th>Cashback</th><th /></tr></thead>
          <tbody>
            {players.map((row) => {
              const [oldest, newest] = [row.deposits[0], row.deposits.at(-1)]
              const total = row.deposits.reduce((sum, deposit) => sum + Math.round(deposit.deposit * 100), 0) / 100
              return (
                <tr key={`${row.phone}:${row.paid}`}>
                  <td data-label="Player"><b>{row.name}</b><small>{row.phone}</small></td>
                  <td data-label="Load into"><LoadInto row={row} /></td>
                  <td data-label="From deposits">{formatDeposits(total)}<small>{row.deposits.length === 1 ? `${shortDate(oldest.day, today)} · ${rateText(oldest)}` : `${row.deposits.length} deposits, ${oldest.day === newest.day ? shortDate(oldest.day, today) : `${shortDate(oldest.day, today)} to ${shortDate(newest.day, today)}`}`}</small></td>
                  <td data-label="Cashback"><b className="cb-amount">{formatCashback(row.due)}</b></td>
                  <td className="gc-view-cell cb-actions">
                    <ConfirmButton className="gc-primary cb-pay" label="Mark as loaded" confirmLabel={`Yes, ${formatCashback(row.due)} is loaded`} confirmClass="is-ok" busy={busy} onConfirm={() => onPay(row)} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </>
  )
}

function Loaded({ data, busy, onUndo }) {
  if (!data.loaded.length) return <p className="gc-muted">Cashback you mark as loaded shows here.</p>
  return (
    <>
      <p className="gc-muted cb-lead">The latest cashback marked as loaded. Undo one that was marked by mistake, and it goes back to the list.</p>
      <table className="data-table gc-table cb-payouts">
        <thead><tr><th>Player</th><th>Loaded into</th><th>Cashback</th><th>Loaded</th><th /></tr></thead>
        <tbody>
          {data.loaded.map((row) => (
            <tr key={row.id}>
              <td data-label="Player"><b>{row.name}</b><small>{row.phone}</small></td>
              <td data-label="Loaded into"><LoadInto row={row} /></td>
              <td data-label="Cashback"><b className="cb-amount">{formatCashback(row.amount)}</b></td>
              <td data-label="Loaded">{shortDay(row.paidAt)}<small>by {row.paidBy}</small></td>
              <td className="gc-view-cell cb-actions">
                <ConfirmButton className="gc-link" label="Undo" confirmLabel="Yes, not loaded" confirmClass="is-no" busy={busy} onConfirm={() => onUndo(row.id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

function CashbackSettings({ data, onSaved }) {
  const { settings, today } = data
  const saved = toDraft(settings, data.today)
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const running = isRunning(settings, today)
  const problem = draftProblem(draft, { today, running })
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const change = (changes) => { setStatus(''); setError(''); setDraft((current) => ({ ...current, ...changes })) }

  const save = async (event) => {
    event.preventDefault()
    if (problem || !dirty) return
    setSaving(true)
    setError('')
    try {
      await requestJson(API.Settings, 'supervisor', { method: 'PUT', body: JSON.stringify(fromDraft(draft)) })
      notifyAuditLogUpdated()
      setStatus(draft.enabled ? 'Saved. New deposits use these settings.' : 'Saved. Cashback is off. What players already earned can still be loaded.')
      const next = await onSaved()
      if (next) setDraft(toDraft(next.settings, next.today))
    } catch (problem_) {
      setError(problem_.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="ref-settings" onSubmit={save} noValidate>
      <label className="gc-toggle">
        <input type="checkbox" checked={draft.enabled} onChange={(event) => change({ enabled: event.target.checked })} />
        <span aria-hidden="true" />
        <em>{draft.enabled ? 'On: players earn cashback' : 'Off: players do not earn cashback'}</em>
      </label>
      <h2 className="ref-title cb-settings-title">Cashback rates</h2>
      <ul className="cb-rates">
        {TIERS.map((tier) => (
          <li key={tier}>
            <TierBadge label={tier} />
            <span className="cb-rate-input"><input aria-label={`${tier} cashback rate in percent`} inputMode="decimal" value={draft.rates[tier]} onChange={(event) => change({ rates: { ...draft.rates, [tier]: event.target.value.replace(/[^\d.]/g, '').slice(0, 5) } })} />%</span>
            <small>From {formatDeposits(data.minimums[tier])}</small>
          </li>
        ))}
      </ul>
      <p className="gc-muted gc-small">Every deposit earns the rate of the player&apos;s tier, which counts their deposits in their own {data.periodDays} days. After that they start again from $0. When a deposit takes them into a higher tier, the part above that line earns the higher rate. During Diamond Welcome Month every deposit earns the Diamond rate. The tier amounts are set in Tier Configuration. A change here only counts for new deposits.</p>
      <div className="cb-setting">
        <label htmlFor="cb-limit"><b>Limit per player</b><small>The most one player can earn in their {data.periodDays} days. Leave empty for no limit.</small></label>
        <span className="gc-money"><span>$</span><input id="cb-limit" inputMode="numeric" placeholder="No limit" value={draft.monthlyLimit} onChange={(event) => change({ monthlyLimit: event.target.value.replace(/\D/g, '').slice(0, 7) })} /></span>
      </div>
      {draft.enabled && (
        <div className="cb-setting">
          <label htmlFor="cb-start"><b>{running ? 'Running since' : 'Cashback starts'}</b><small>{running ? 'Deposits from this day on count.' : data.welcome ? `Diamond Welcome Month runs until ${dayName(data.welcome.endsOn)}. Every deposit during it earns the Diamond rate.` : 'Deposits from this day on count.'}</small></label>
          {running ? <b>{dayName(settings.startDate)}</b> : <input id="cb-start" type="date" min={today} value={draft.startDate} onChange={(event) => change({ startDate: event.target.value })} />}
        </div>
      )}
      {(problem || error) && <p className="gc-error" role="alert">{problem || error}</p>}
      {status && <div className="status-banner success" role="status">{status}</div>}
      <div className="ref-save">
        <span className="gc-muted gc-small">{settings.updatedBy ? `Last changed by ${settings.updatedBy}` : ''}</span>
        <button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  )
}

function SupervisorCashback() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => requestJson(API.Manage, 'supervisor')
    .then((result) => { setData(result); return result })
    .catch((problem) => { setError(problem.message); return null }), [])
  // A room that has not started yet opens on its settings, and stays there when it is saved.
  const [firstTab, setFirstTab] = useState('')
  useEffect(() => { load().then((result) => { if (result) setFirstTab(result.settings.enabled || result.players.length ? 'load' : 'settings') }) }, [load])
  const act = async (request) => {
    setBusy(true)
    setError('')
    try {
      await request()
      notifyAuditLogUpdated()
    } catch (problem) {
      setError(problem.message)
    }
    // Also after a refusal, so the list shows why (marked by someone else, or a new amount).
    await load()
    window.dispatchEvent(new Event(CASHBACK_CHANGED_EVENT))
    setBusy(false)
  }
  const pay = (row) => act(() => requestJson(API.Payments, 'supervisor', { method: 'POST', body: JSON.stringify({ phone: row.phone, amount: row.due, paid: row.paid }) }))
  const undo = (id) => act(() => requestJson(API.Undo(id), 'supervisor', { method: 'POST' }))

  const tab = searchParams.get('tab') || firstTab
  if (!data || !tab) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor">
      <div className="gc-tabs cb-tabs" role="tablist">
        {[['load', `To load${data.players.length ? ` (${data.players.length})` : ''}`], ['loaded', 'Loaded'], ['settings', 'Settings']].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-on' : ''} onClick={() => setSearchParams({ tab: value })}>{label}</button>
        ))}
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {tab === 'settings' && <CashbackSettings data={data} onSaved={load} />}
      {tab === 'loaded' && <Loaded data={data} busy={busy} onUndo={undo} />}
      {tab !== 'settings' && tab !== 'loaded' && <ToLoad data={data} busy={busy} onPay={pay} onRefresh={() => { setError(''); load() }} />}
    </section>
  )
}

export function SupervisorCashbackPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><h1>Cashback</h1></div>
      <p className="gc-intro">Players get part of every deposit back, at the rate of their tier. Load it into their game account as the deposits come in.</p>
      <SupervisorCashback />
    </AppLayout>
  )
}
