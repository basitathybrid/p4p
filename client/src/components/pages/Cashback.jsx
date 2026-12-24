import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { TIERS, cashbackNote, dayName, draftProblem, formatCashback, formatDeposits, fromDraft, isRunning, monthName, monthStatus, suggestStart, toDraft, waitingText } from '../../cashback'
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

function useMyCashback(enabled = true) {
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
  const waiting = waitingText(data.months)
  if (!data.enabled && !waiting) return null
  return (
    <Link to="/customer/cashback" className="cb-home">
      <span className="cb-home-head"><b>{data.enabled ? 'Cashback this month' : 'Cashback'}</b><span>See details →</span></span>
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
  const { current, months } = data
  const month = current && monthName(current.month)
  const parts = current?.parts.filter((part) => part.amount > 0) || []
  const waiting = waitingText(months)

  return (
    <div className="ref-page">
      <section className="ref-hero cb-hero">
        {current ? (
          <div>
            <h2>{formatCashback(current.amount)} so far in {month}</h2>
            <p>{cashbackNote(current)}</p>
            {current.keptTier && <p>Your {current.keptTier} tier comes from Welcome Month. Cashback is worked out only from this month&apos;s deposits, starting at Bronze.</p>}
            {waiting && <p className="cb-waiting">{waiting}</p>}
          </div>
        ) : <div><h2>Cashback is not running right now</h2>{waiting && <p className="cb-waiting">{waiting}</p>}</div>}
      </section>
      {data.takenBack > 0 && <p className="ref-card cb-taken">A deposit was refunded after its cashback was paid. {formatCashback(data.takenBack)} will come off your next cashback.</p>}

      <div className="cb-columns">
        <div className="cb-column">
          {current && (
            <section className="ref-card">
              <h2>How it adds up</h2>
              {parts.length === 0 ? <p className="gc-muted">{current.counting ? `Your ${month} deposits show here.` : 'Nothing yet.'}</p> : (
                <table className="cb-table">
                  <thead><tr><th>Tier</th><th>Deposits</th><th>Rate</th><th>Cashback</th></tr></thead>
                  <tbody>
                    {parts.map((part) => (
                      <tr key={part.tier}><td><TierBadge label={part.tier} /></td><td>{formatDeposits(part.amount)}</td><td>{part.rate}%</td><td>{formatCashback(part.cashback)}</td></tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {current.limited && <tr><td colSpan="3">Monthly limit</td><td>{formatCashback(current.amount)}</td></tr>}
                    {!current.limited && <tr><td>Total</td><td>{formatDeposits(current.counted)}</td><td /><td>{formatCashback(current.amount)}</td></tr>}
                  </tfoot>
                </table>
              )}
              <p className="gc-muted gc-small">Deposits count after fees.{current.deposits > current.counted ? ` ${formatDeposits(current.deposits - current.counted)} was deposited before cashback started.` : ''}</p>
            </section>
          )}
          <GameChoice data={data} onSaved={(game) => setData((now) => { const next = { ...now, game }; rememberCustomerData('cashback', next); return next })} />
        </div>
        <div className="cb-column">
          {current && (
            <section className="ref-card">
              <h2>What each tier earns</h2>
              <ul className="cb-rates">
                {current.parts.map((part, index) => (
                  <li key={part.tier}><TierBadge label={part.tier} /><b>{part.rate}%</b><small>{index === 0 ? 'From your first $1' : `After ${formatDeposits(part.minimum)}`}</small></li>
                ))}
              </ul>
              <p className="gc-muted gc-small">Tiers and cashback start again on the 1st of every month (US Eastern). Your points stay.</p>
            </section>
          )}
          <section className="ref-card">
            <h2>Month by month</h2>
            {months.length === 0 ? <p className="gc-muted">Finished months show here.</p> : (
              <ul className="ref-list">
                {months.map((row) => {
                  const status = monthStatus(row)
                  return (
                    <li key={row.month}>
                      <div><b>{monthName(row.month, new Date())}</b><small>{formatDeposits(row.deposits)} deposited</small></div>
                      <div className="cb-month-right"><b>{formatCashback(row.amount)}</b><small className={`is-${status.tone}`}>{status.text}{row.due <= 0 && row.paidAt ? ` ${shortDay(row.paidAt)}` : ''}</small></div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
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

function PayoutRow({ row, month, busy, onPay, onUndo }) {
  const [confirming, setConfirming] = useState('')
  const last = row.payments.at(-1)
  const act = (action) => { setConfirming(''); action() }
  return (
    <tr>
      <td data-label="Player"><b>{row.name}</b><small>{row.phone}</small></td>
      <td data-label="Load into">{row.game ? <>{row.game}<small>{row.gameUsername}</small></> : <span className="ref-flag">Not chosen yet</span>}</td>
      <td data-label={`${monthName(month.month)} deposits`}>{formatDeposits(row.deposits)}</td>
      <td data-label="Tier by deposits"><TierBadge label={row.tier} /></td>
      <td data-label="Cashback"><b className="cb-amount">{formatCashback(row.amount)}</b>{month.closed && row.due > 0 && row.paid > 0 && <small>{formatCashback(row.paid)} already paid</small>}</td>
      {month.closed && (
        <td className="gc-view-cell cb-actions">
          {row.due > 0 && (confirming === 'pay' ? (
            <span className="ref-confirm">
              <button type="button" className="gc-btn is-ok" disabled={busy} onClick={() => act(() => onPay(row))}>Yes, {formatCashback(row.due)} is loaded</button>
              <button type="button" className="gc-btn" disabled={busy} onClick={() => setConfirming('')}>Cancel</button>
            </span>
          ) : <button type="button" className="gc-primary cb-pay" disabled={busy} onClick={() => setConfirming('pay')}>Mark {row.paid > 0 ? formatCashback(row.due) : ''} as paid</button>)}
          {row.due <= 0 && !last && <span className="cb-paid">Covered by an earlier payment</span>}
          {row.due <= 0 && last && (confirming === 'undo' ? (
            <span className="ref-confirm">
              <button type="button" className="gc-btn is-no" disabled={busy} onClick={() => act(() => onUndo(last.id))}>Yes, not paid</button>
              <button type="button" className="gc-btn" disabled={busy} onClick={() => setConfirming('')}>Cancel</button>
            </span>
          ) : (
            <span className="cb-paid-line">
              <span className="cb-paid">Paid {shortDay(last.paidAt)}<small>by {last.paidBy}</small></span>
              <button type="button" className="gc-link" disabled={busy} onClick={() => setConfirming('undo')}>Undo</button>
            </span>
          ))}
        </td>
      )}
    </tr>
  )
}

function Payouts({ data, busy, onMonth, onPay, onUndo }) {
  const { selected, months, players, totals } = data
  if (!selected) return <p className="gc-muted">Cashback is off. Switch it on under Settings, and each month&apos;s payouts will show here.</p>
  const name = monthName(selected.month, new Date())
  return (
    <>
      <div className="ref-head">
        <h2 className="ref-title">{selected.closed ? `${name} payouts` : `${name} so far`}</h2>
        {months.length > 1 && (
          <label className="cb-month-pick"><span>Month</span>
            <select value={selected.month} onChange={(event) => onMonth(event.target.value)}>
              {months.map((row) => <option key={row.month} value={row.month}>{monthName(row.month, new Date())}{row.closed ? row.due > 0 ? ` (${formatCashback(row.due)} to pay)` : '' : ' (in progress)'}</option>)}
            </select>
          </label>
        )}
      </div>
      <p className="gc-muted cb-lead">{selected.closed
        ? "Load each amount into the player's game account, then mark it as paid. The player gets a message."
        : `This month is still building up. You can pay it from ${dayName(data.nextMonth)}.`}</p>
      <dl className="cb-totals">
        <div><dt>Total cashback</dt><dd>{formatCashback(totals.amount)}</dd></div>
        {selected.closed && <div className="is-due"><dt>Still to pay</dt><dd>{formatCashback(totals.due)}</dd></div>}
        {selected.closed && <div className="is-paid"><dt>Paid</dt><dd>{formatCashback(totals.paid)}</dd></div>}
        {!selected.closed && <div><dt>Players earning</dt><dd>{players.length}</dd></div>}
      </dl>
      {players.length === 0 ? <p className="gc-muted">{selected.closed ? 'No one earned cashback this month.' : data.earnsFrom > data.today ? `Cashback starts on ${dayName(data.earnsFrom)}.` : 'No one has earned cashback yet this month.'}</p> : (
        <table className="data-table gc-table cb-payouts">
          <thead><tr><th>Player</th><th>Load into</th><th>{monthName(selected.month)} deposits</th><th>Tier by deposits</th><th>Cashback</th>{selected.closed && <th />}</tr></thead>
          <tbody>
            {players.map((row) => <PayoutRow key={`${selected.month}:${row.phone}`} row={row} month={selected} busy={busy} onPay={onPay} onUndo={onUndo} />)}
          </tbody>
        </table>
      )}
    </>
  )
}

function CashbackSettings({ data, onSaved }) {
  const { settings, today } = data
  const saved = toDraft(settings, suggestStart(data))
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [confirmingOff, setConfirmingOff] = useState(false)
  const running = isRunning(settings, today)
  const problem = draftProblem(draft, { today, running })
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const change = (changes) => { setStatus(''); setError(''); setConfirmingOff(false); setDraft((current) => ({ ...current, ...changes })) }

  const save = async (event) => {
    event.preventDefault()
    if (problem || !dirty) return
    // Switching off a running month throws away what players have built up in it.
    if (running && !draft.enabled && !confirmingOff) { setConfirmingOff(true); return }
    setSaving(true)
    setError('')
    try {
      await requestJson(API.Settings, 'supervisor', { method: 'PUT', body: JSON.stringify(fromDraft(draft)) })
      notifyAuditLogUpdated()
      setConfirmingOff(false)
      setStatus(draft.enabled ? 'Saved. Players see the new rates now.' : 'Saved. Cashback is off.')
      const next = await onSaved()
      if (next) setDraft(toDraft(next.settings, suggestStart(next)))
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
            <small>From {formatDeposits(data.minimums[tier])} a month</small>
          </li>
        ))}
      </ul>
      <p className="gc-muted gc-small">Each part of a player&apos;s monthly deposits earns the rate of the tier it falls in. The tier amounts are set in Tier Configuration.{running ? ' A change here counts for the whole current month; finished months keep their rates.' : ''}</p>
      <div className="cb-setting">
        <label htmlFor="cb-limit"><b>Monthly limit per player</b><small>The most one player can earn in a month. Leave empty for no limit.</small></label>
        <span className="gc-money"><span>$</span><input id="cb-limit" inputMode="numeric" placeholder="No limit" value={draft.monthlyLimit} onChange={(event) => change({ monthlyLimit: event.target.value.replace(/\D/g, '').slice(0, 7) })} /></span>
      </div>
      {draft.enabled && (
        <div className="cb-setting">
          <label htmlFor="cb-start"><b>{running ? 'Running since' : 'Cashback starts'}</b><small>{running ? 'Deposits from this day on count.' : data.welcome ? `Diamond Welcome Month runs until ${dayName(data.welcome.endsOn)}. Deposits during it earn no cashback.` : 'Deposits from this day on count.'}</small></label>
          {running ? <b>{dayName(settings.startDate)}</b> : <input id="cb-start" type="date" min={today} value={draft.startDate} onChange={(event) => change({ startDate: event.target.value })} />}
        </div>
      )}
      {(problem || error) && <p className="gc-error" role="alert">{problem || error}</p>}
      {confirmingOff && <p className="gc-error" role="alert">Players will lose the cashback they built up this month. Finished months can still be paid. Press the button again to switch it off.</p>}
      {status && <div className="status-banner success" role="status">{status}</div>}
      <div className="ref-save">
        <span className="gc-muted gc-small">{settings.updatedBy ? `Last changed by ${settings.updatedBy}` : ''}</span>
        <button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : confirmingOff ? 'Yes, switch off' : 'Save changes'}</button>
      </div>
    </form>
  )
}

function SupervisorCashback() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback((month) => requestJson(API.Manage(month), 'supervisor')
    .then((result) => { setData(result); return result })
    .catch((problem) => { setError(problem.message); return null }), [])
  // A room that has not started yet opens on its settings, and stays there when it is saved.
  const [firstTab, setFirstTab] = useState('')
  useEffect(() => { load().then((result) => { if (result) setFirstTab(result.selected ? 'payouts' : 'settings') }) }, [load])

  const act = async (request) => {
    setBusy(true)
    setError('')
    try {
      await request()
      notifyAuditLogUpdated()
    } catch (problem) {
      setError(problem.message)
    }
    // Also after a refusal, so the list shows why (paid by someone else, or a new amount).
    await load(data.selected.month)
    setBusy(false)
  }
  const pay = (row) => act(() => requestJson(API.Payments, 'supervisor', { method: 'POST', body: JSON.stringify({ phone: row.phone, month: data.selected.month, amount: row.due }) }))
  const undo = (id) => act(() => requestJson(API.Undo(id), 'supervisor', { method: 'POST' }))

  const tab = searchParams.get('tab') || firstTab
  if (!data || !tab) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor">
      <div className="gc-tabs" role="tablist">
        {[['payouts', 'Payouts'], ['settings', 'Settings']].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-on' : ''} onClick={() => setSearchParams({ tab: value })}>{label}</button>
        ))}
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {tab === 'settings'
        ? <CashbackSettings data={data} onSaved={() => load(data.selected?.month)} />
        : <Payouts data={data} busy={busy} onMonth={(month) => { setError(''); load(month) }} onPay={pay} onUndo={undo} />}
    </section>
  )
}

export function SupervisorCashbackPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><h1>Cashback</h1></div>
      <p className="gc-intro">Players get part of their monthly deposits back. When a month ends, you load each player&apos;s cashback into their game account.</p>
      <SupervisorCashback />
    </AppLayout>
  )
}
