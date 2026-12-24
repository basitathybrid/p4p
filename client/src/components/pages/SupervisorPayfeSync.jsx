import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { notifyAuditLogUpdated } from '../../auditEvents'
import './SupervisorPayfeSync.css'
import { StaffTitle } from '../ui/PageTitle'

// PayFe sync, check only: the server reads PayFe's transactions every 5 minutes and keeps them
// beside the CSV uploads. This page shows whether that is working and how PayFe's numbers
// compare with the CSV. Rewards still come from the CSV upload. Platform owner only.

function token() {
  return window.localStorage.getItem('p4p_supervisor_token')
}

async function getJson(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token()}`, ...(options.headers || {}) } })
  const data = await response.json().catch(() => null)
  if (!response.ok && !data?.skipped) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const money = (value) => (value === null || value === undefined
  ? '—'
  : Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' }))

function easternDate(offsetDays = 0) {
  const day = new Date(Date.now() + offsetDays * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: EASTERN_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(day)
}

function when(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  const minutes = Math.round((Date.now() - date.getTime()) / 60000)
  const clock = date.toLocaleString('en-US', { timeZone: EASTERN_TIME_ZONE, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  if (minutes < 1) return `just now (${clock} ET)`
  if (minutes < 60) return `${minutes} min ago (${clock} ET)`
  return `${clock} ET`
}

const wallClock = (text) => (text ? `${text.slice(5, 16).replace('-', '/')} ET` : '—')

const KIND_LABEL = { regular: 'Every 5 min', recheck: '25-hour recheck', manual: 'Checked by hand' }

function StatusCard({ status, running, onRun, runMessage }) {
  const last = status.lastRun
  let headline
  let tone
  if (!status.configured) {
    headline = 'The PayFe keys are not on this server, so nothing is being checked.'
    tone = 'off'
  } else if (status.switchedOff) {
    headline = 'PayFe checking is switched off on this server.'
    tone = 'off'
  } else if (!last) {
    headline = 'Waiting for the first check (about a minute after the server starts).'
    tone = 'wait'
  } else if (last.ok === false) {
    headline = last.errorMessage || 'The last check failed.'
    tone = 'bad'
  } else {
    headline = `Working. PayFe is checked every ${status.everyMinutes} minutes.`
    tone = 'good'
  }

  return (
    <section className={`payfe-card payfe-status is-${tone}`} aria-labelledby="payfe-status-title">
      <header className="payfe-card-head">
        <h2 id="payfe-status-title">Connection</h2>
        <button type="button" className="primary-btn" onClick={onRun} disabled={running || !status.configured || status.switchedOff}>
          {running ? 'Checking...' : 'Check now'}
        </button>
      </header>
      <p className="payfe-status-line"><span className="payfe-dot" aria-hidden="true" />{headline}</p>
      {runMessage.text && (
        <p className={`status-banner ${runMessage.type}`} role={runMessage.type === 'error' ? 'alert' : 'status'}>{runMessage.text}</p>
      )}
      <dl className="payfe-facts">
        <div><dt>Last check</dt><dd>{last ? when(last.finishedAt || last.startedAt) : '—'}</dd></div>
        <div><dt>Last good check</dt><dd>{status.lastSuccess ? when(status.lastSuccess.finishedAt) : '—'}</dd></div>
        {status.rooms.map((room) => (
          <div key={room.id}>
            <dt>{room.name} ({room.roomCode})</dt>
            <dd>{room.stored.toLocaleString()} transactions kept{room.pending ? `, ${room.pending} still pending` : ''}</dd>
          </div>
        ))}
      </dl>
      <p className="payfe-note">
        {status.rooms.some((room) => room.rewards?.enabled)
          ? 'Rewards come from PayFe for the rooms shown below; the rest use the CSV upload.'
          : 'Check only: tiers, points and missions still come from the CSV upload.'}
      </p>
    </section>
  )
}

function RewardsRoom({ room, earliestStartDate, configured, onChanged }) {
  const rewards = room.rewards || { enabled: false, startDate: null }
  const [startDate, setStartDate] = useState(rewards.startDate || earliestStartDate || easternDate(1))
  const [confirming, setConfirming] = useState(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState({ type: '', text: '' })

  async function save(enabled) {
    setSaving(true)
    setMessage({ type: '', text: '' })
    try {
      const data = await getJson(config.REST_API.PayfeSync.Rewards(room.id), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, startDate }),
      })
      const applied = data.applied
      setMessage({
        type: applied?.error ? 'error' : 'success',
        text: enabled
          ? applied?.error || `PayFe now counts for rewards from ${startDate}. ${applied?.inserted || 0} transactions added, ${applied?.updated || 0} updated, ${applied?.players || 0} players refreshed.`
          : 'Rewards are back on the CSV upload. Transactions already added from PayFe stay as they are.',
      })
      setConfirming(null)
      notifyAuditLogUpdated()
      onChanged()
    } catch (error) {
      setMessage({ type: 'error', text: error.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`payfe-rewards-room ${rewards.enabled ? 'is-on' : ''}`}>
      <div className="payfe-rewards-head">
        <div>
          <h3>{room.name}</h3>
          <p>
            {rewards.enabled
              ? `Rewards come from PayFe since ${rewards.startDate} (after fees). CSV rows from that date are left out.`
              : 'Rewards come from the CSV upload.'}
            {rewards.updatedBy && <small> Last changed by {rewards.updatedBy}.</small>}
          </p>
        </div>
        <span className={`payfe-pill ${rewards.enabled ? 'is-on' : ''}`}>{rewards.enabled ? 'PayFe' : 'CSV'}</span>
      </div>
      {message.text && <p className={`status-banner ${message.type}`} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</p>}
      {!rewards.enabled && !confirming && (
        <div className="payfe-filters">
          <label>Count PayFe from (US Eastern)
            <input type="date" value={startDate} min={earliestStartDate || undefined} onChange={(event) => setStartDate(event.target.value)} />
          </label>
          <button type="button" className="primary-btn" disabled={!configured || !earliestStartDate || !startDate} onClick={() => setConfirming('on')}>
            Use PayFe for rewards
          </button>
        </div>
      )}
      {!rewards.enabled && !earliestStartDate && <p className="payfe-note">Available after the first successful PayFe check.</p>}
      {room.playersWithoutLogin > 0 && (
        <p className="payfe-note">
          {room.playersWithoutLogin} approved {room.playersWithoutLogin === 1 ? 'player has' : 'players have'} PayFe deposits but no app login.
          Their deposits count for tiers, but they get no mission points until they sign up in the app.
        </p>
      )}
      {rewards.enabled && !confirming && (
        <div className="payfe-filters">
          <button type="button" className="secondary-btn" onClick={() => setConfirming('off')}>Go back to the CSV upload</button>
        </div>
      )}
      {confirming === 'on' && (
        <div className="payfe-confirm" role="alertdialog" aria-label="Confirm PayFe rewards">
          <p><b>From {startDate}, {room.name}&apos;s tiers, points and missions will come from PayFe.</b></p>
          <ul>
            <li>Deposits count after PayFe&apos;s fees, so totals are a few cents lower per deposit than the CSV.</li>
            <li>Only players registered in the app count; others are picked up when they register.</li>
            <li>CSV uploads stop counting from {startDate}. Everything before stays as it is.</li>
            <li>Updates every 5 minutes, and straight away now.</li>
          </ul>
          <div className="payfe-filters">
            <button type="button" className="primary-btn" disabled={saving} onClick={() => save(true)}>{saving ? 'Switching...' : 'Yes, use PayFe'}</button>
            <button type="button" className="secondary-btn" disabled={saving} onClick={() => setConfirming(null)}>Cancel</button>
          </div>
        </div>
      )}
      {confirming === 'off' && (
        <div className="payfe-confirm" role="alertdialog" aria-label="Confirm going back to CSV">
          <p><b>Go back to the CSV upload for {room.name}?</b></p>
          <ul>
            <li>PayFe stops adding transactions; what it added stays, so totals do not drop.</li>
            <li>Upload a CSV for any days since {rewards.startDate} that PayFe has not covered.</li>
          </ul>
          <div className="payfe-filters">
            <button type="button" className="primary-btn" disabled={saving} onClick={() => save(false)}>{saving ? 'Switching...' : 'Yes, use the CSV'}</button>
            <button type="button" className="secondary-btn" disabled={saving} onClick={() => setConfirming(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

function RewardsCard({ status, onChanged }) {
  return (
    <section className="payfe-card" aria-labelledby="payfe-rewards-title">
      <header className="payfe-card-head"><h2 id="payfe-rewards-title">Rewards source</h2></header>
      <p className="payfe-note">
        Choose, for each game room, whether tiers, points and missions come from PayFe or from the CSV upload.
        Compare the two below before switching.
      </p>
      {status.rooms.map((room) => (
        <RewardsRoom key={room.id} room={room}
          earliestStartDate={status.earliestStartDate} configured={status.configured} onChanged={onChanged} />
      ))}
    </section>
  )
}

function Totals({ label, rows }) {
  return (
    <div className="payfe-totals">
      <h3>{label}</h3>
      <dl>
        {rows.map(([name, value, hint]) => (
          <div key={name}><dt>{name}{hint && <small>{hint}</small>}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </div>
  )
}

function ListBlock({ title, empty, items, render }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return <p className="payfe-empty">{empty}</p>
  const shown = open ? items : items.slice(0, 10)
  return (
    <div className="payfe-list">
      <h3>{title} ({items.length})</h3>
      <div className="payfe-table-wrap">
        <table className="payfe-table">
          <tbody>{shown.map(render)}</tbody>
        </table>
      </div>
      {items.length > 10 && (
        <button type="button" className="secondary-btn" onClick={() => setOpen((value) => !value)}>
          {open ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </div>
  )
}

function Comparison({ rooms }) {
  const [roomId, setRoomId] = useState(rooms[0]?.id || 1)
  const [from, setFrom] = useState(easternDate(-6))
  const [to, setTo] = useState(easternDate(0))
  const [state, setState] = useState({ loading: false, error: '', data: null })

  const compare = useCallback(async () => {
    setState({ loading: true, error: '', data: null })
    try {
      const data = await getJson(config.REST_API.PayfeSync.Compare(roomId, from, to))
      setState({ loading: false, error: '', data })
    } catch (error) {
      setState({ loading: false, error: error.message, data: null })
    }
  }, [roomId, from, to])

  useEffect(() => { compare() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const data = state.data
  return (
    <section className="payfe-card" aria-labelledby="payfe-compare-title">
      <header className="payfe-card-head"><h2 id="payfe-compare-title">PayFe compared with the CSV</h2></header>
      <p className="payfe-note">
        Game room sends (player deposits) for the days chosen, by US Eastern date. Money the room pays out to players is not counted.
      </p>
      <form className="payfe-filters" onSubmit={(event) => { event.preventDefault(); compare() }}>
        {rooms.length > 1 && (
          <label>Game room
            <select value={roomId} onChange={(event) => setRoomId(Number(event.target.value))}>
              {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
            </select>
          </label>
        )}
        <label>From<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
        <label>To<input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} /></label>
        <button type="submit" className="secondary-btn" disabled={state.loading}>{state.loading ? 'Comparing...' : 'Compare'}</button>
      </form>
      {state.error && <p className="status-banner error" role="alert">{state.error}</p>}
      {data && (
        <>
          {data.payfeCoverage.fromUtc && new Date(data.payfeCoverage.fromUtc) > new Date(`${data.from}T05:00:00Z`) && (
            <p className="payfe-warn">
              PayFe checking started {when(data.payfeCoverage.fromUtc)}, so PayFe has nothing before then.
            </p>
          )}
          <div className="payfe-totals-grid">
            <Totals label="PayFe" rows={[
              ['Completed sends', data.payfe.completed.toLocaleString()],
              ['Before fees', money(data.payfe.grossUsd)],
              ['Fees', money(data.payfe.feesUsd)],
              ['After fees', money(data.payfe.netUsd), 'what rewards would count'],
              ['From registered players', money(data.payfe.registeredPlayersNetUsd)],
              ['Sends from people not registered', data.payfe.unregisteredSends.toLocaleString()],
              ['Still pending', data.payfe.pending.toLocaleString()],
              ['Refunds', data.payfe.refunds ? `${data.payfe.refunds} (${money(data.payfe.refundsUsd)})` : '0'],
            ]} />
            <Totals label="CSV upload" rows={[
              ['Completed sends', data.csv.completed.toLocaleString()],
              ['Amount', money(data.csv.amountUsd), 'what rewards count today'],
              ['Matched with PayFe', data.matching.matched.toLocaleString()],
            ]} />
          </div>
          <ListBlock
            title="In both, but different"
            empty={data.matching.matched
              ? 'Every transaction found in both has the same amount, status and phone.'
              : 'No transaction was found in both yet, so there is nothing to compare line by line.'}
            items={data.matching.differences}
            render={(item) => (
              <tr key={item.referenceId}>
                <td>{item.transactionId}</td>
                <td>{item.notes.join(', ')}</td>
                <td>CSV {money(item.csv.amountUsd)} {item.csv.status}</td>
                <td>PayFe {money(item.payfe.amountUsd)} {item.payfe.status}</td>
              </tr>
            )}
          />
          <ListBlock
            title="In PayFe, not in the CSV"
            empty="Nothing in PayFe is missing from the CSV."
            items={data.matching.payfeOnly}
            render={(item) => (
              <tr key={item.referenceId}>
                <td>{wallClock(item.occurredAt)}</td>
                <td>{item.phone}{!item.registered && <span className="payfe-tag">not registered</span>}</td>
                <td>{money(item.amountUsd)}</td>
                <td>{item.status}</td>
              </tr>
            )}
          />
          <ListBlock
            title="In the CSV, not in PayFe"
            empty="Nothing in the CSV is missing from PayFe."
            items={data.matching.csvOnly}
            render={(item) => (
              <tr key={item.transactionId}>
                <td>{wallClock(item.occurredAt)}</td>
                <td>{item.phone}</td>
                <td>{money(item.amountUsd)}</td>
                <td>{item.status}</td>
              </tr>
            )}
          />
        </>
      )}
    </section>
  )
}

function RecentTransactions({ rooms, refreshKey }) {
  const [roomId, setRoomId] = useState(rooms[0]?.id || 1)
  const [state, setState] = useState({ loading: true, error: '', rows: [] })

  useEffect(() => {
    let cancelled = false
    getJson(config.REST_API.PayfeSync.Transactions(roomId))
      .then((data) => { if (!cancelled) setState({ loading: false, error: '', rows: data.transactions || [] }) })
      .catch((error) => { if (!cancelled) setState({ loading: false, error: error.message, rows: [] }) })
    return () => { cancelled = true }
  }, [roomId, refreshKey])

  return (
    <section className="payfe-card" aria-labelledby="payfe-recent-title">
      <header className="payfe-card-head">
        <h2 id="payfe-recent-title">Latest from PayFe</h2>
        {rooms.length > 1 && (
          <select aria-label="Game room" value={roomId} onChange={(event) => setRoomId(Number(event.target.value))}>
            {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
          </select>
        )}
      </header>
      {state.loading && <p role="status">Loading...</p>}
      {state.error && <p className="status-banner error" role="alert">{state.error}</p>}
      {!state.loading && !state.error && !state.rows.length && <p className="payfe-empty">Nothing from PayFe yet.</p>}
      {state.rows.length > 0 && (
        <div className="payfe-table-wrap">
          <table className="payfe-table">
            <thead>
              <tr><th>Time</th><th>Player</th><th>Type</th><th>Amount</th><th>Fee</th><th>After fees</th><th>Status</th></tr>
            </thead>
            <tbody>
              {state.rows.map((row) => (
                <tr key={row.referenceId}>
                  <td>{wallClock(row.occurredAt)}</td>
                  <td>{row.phone}{!row.registered && <span className="payfe-tag">not registered</span>}</td>
                  <td>{row.kind === 'refund' ? 'Refund' : row.type === 'send' ? 'Send' : row.type === 'receive' ? 'Payout' : row.type}</td>
                  <td>{money(row.amountUsd)}</td>
                  <td>{money(row.feeUsd)}</td>
                  <td>{money(row.netAmountUsd)}</td>
                  <td>{row.status}{row.previousStatus && <small> (was {row.previousStatus})</small>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function RecentChecks({ runs }) {
  if (!runs.length) return null
  return (
    <section className="payfe-card" aria-labelledby="payfe-runs-title">
      <header className="payfe-card-head"><h2 id="payfe-runs-title">Recent checks</h2></header>
      <div className="payfe-table-wrap">
        <table className="payfe-table">
          <thead>
            <tr><th>When</th><th>Kind</th><th>Result</th><th>From PayFe</th><th>New</th><th>Changed</th></tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id} className={run.ok === false ? 'is-bad' : ''}>
                <td>{when(run.finishedAt || run.startedAt)}</td>
                <td>{KIND_LABEL[run.kind] || run.kind}{run.startedBy ? ` (${run.startedBy})` : ''}</td>
                <td>{run.ok === null ? 'Running' : run.ok ? 'OK' : run.errorMessage || 'Failed'}</td>
                <td>{run.rowsReceived ?? '—'}</td>
                <td>{run.inserted ?? '—'}</td>
                <td>{run.updated ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function SupervisorPayfeSync() {
  const [state, setState] = useState({ loading: true, error: '', status: null })
  const [running, setRunning] = useState(false)
  const [runMessage, setRunMessage] = useState({ type: '', text: '' })
  const [refreshKey, setRefreshKey] = useState(0)

  const load = useCallback(async () => {
    try {
      const status = await getJson(config.REST_API.PayfeSync.Status)
      setState({ loading: false, error: '', status })
    } catch (error) {
      setState({ loading: false, error: error.message, status: null })
    }
  }, [])

  useEffect(() => {
    load()
    const timer = window.setInterval(load, 60000)
    return () => window.clearInterval(timer)
  }, [load])

  async function runNow() {
    setRunning(true)
    setRunMessage({ type: '', text: '' })
    try {
      const result = await getJson(config.REST_API.PayfeSync.Run, { method: 'POST' })
      if (result.skipped) setRunMessage({ type: 'success', text: 'A check was already running. The page will show it shortly.' })
      else setRunMessage({ type: 'success', text: `Checked. ${result.rowsReceived} rows from PayFe, ${result.inserted} new, ${result.updated} changed.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setRunMessage({ type: 'error', text: error.message })
    } finally {
      setRunning(false)
      setRefreshKey((key) => key + 1)
      load()
    }
  }

  if (state.loading) return <p role="status">Loading PayFe sync...</p>
  if (state.error) return <p className="status-banner error" role="alert">{state.error}</p>

  const { status } = state
  return (
    <div className="payfe-page">
      <StatusCard status={status} running={running} onRun={runNow} runMessage={runMessage} />
      {status.rooms.length > 0 && <RewardsCard status={status} onChanged={() => { load(); setRefreshKey((key) => key + 1) }} />}
      {status.rooms.length > 0 && <Comparison rooms={status.rooms} />}
      {status.rooms.length > 0 && <RecentTransactions rooms={status.rooms} refreshKey={refreshKey} />}
      <RecentChecks runs={status.runs} />
    </div>
  )
}

export function SupervisorPayfeSyncPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="sync">PayFe Sync</StaffTitle></div>
      <SupervisorPayfeSync />
    </AppLayout>
  )
}
