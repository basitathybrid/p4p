import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { needLabels } from '../../accountNeeds'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { ACCOUNTS_CHANGED_EVENT } from '../../waitingNumbers'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import './SupervisorGameAccounts.css'
import { formatDateTime, Modal, requestJson, StatusPill } from './GameCredit'

const API = config.REST_API.GameAccounts
const TYPES = { new: 'New account', existing: 'Existing account (add / recover)' }
const REASONS = ['We could not reach you', 'Account not found', 'Duplicate request']

function Details({ request, onClose, onDone }) {
  const [rejecting, setRejecting] = useState(false)
  const [login, setLogin] = useState({ mobileId: request.mobileId || '', password: '' })
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = request.status === 'pending'

  const send = async (action, body) => {
    setBusy(true)
    setError('')
    try {
      await requestJson(API.Finish(request.id, action), 'supervisor', { method: 'POST', body: JSON.stringify(body) })
      onDone()
      onClose()
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }
  const change = (value) => { setRejecting(value); setMessage(''); setError('') }
  const field = (key, label) => (
    <label className="ga-field">
      <span>{label}</span>
      <input value={login[key]} maxLength={key === 'password' ? 100 : 64} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck="false" onChange={(event) => setLogin((now) => ({ ...now, [key]: event.target.value }))} />
    </label>
  )
  const loginReady = login.mobileId.trim() && login.password.trim()

  return (
    <Modal label="Game account request" onClose={onClose}>
      <div className="gc-modal-head">
        <h2>Game account request</h2>
        <button type="button" className="gc-close" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <div className="gc-player-row">
        <div><b>{request.player.name}</b><span>{request.player.phone}</span>{request.player.isWaiting && <span className="ga-waiting">Waiting for approval</span>}</div>
        <div className="gc-right"><span>Request ID</span><b>#{request.code}</b></div>
      </div>
      <dl className="gc-kv">
        <div><dt>Game</dt><dd>{request.game}</dd></div>
        {request.needs.length ? <div><dt>Player needs</dt><dd>{needLabels(request.needs).join(', ')}</dd></div> : <div><dt>Account type</dt><dd>{TYPES[request.accountType]}</dd></div>}
        <div><dt>Full name</dt><dd className="gc-copyable">{request.fullName}</dd></div>
        <div><dt>Email</dt><dd className="gc-copyable">{request.email}</dd></div>
        <div><dt>Phone / WhatsApp</dt><dd className="gc-copyable">{request.phone}</dd></div>
        <div><dt>Requested</dt><dd>{formatDateTime(request.createdAt)}</dd></div>
        <div><dt>Status</dt><dd><StatusPill status={request.status} /></dd></div>
        {request.processedAt && <div><dt>{request.status === 'completed' ? 'Approved' : 'Rejected'}</dt><dd>{formatDateTime(request.processedAt)}{request.processedBy ? ` · ${request.processedBy}` : ''}</dd></div>}
      </dl>
      {request.note && <div className="gc-note"><span>Note from the player</span>{request.note}</div>}
      {request.message && <div className="gc-note"><span>Message to the player</span>{request.message}</div>}

      {pending && rejecting && (
        <div className="gc-reject">
          <label htmlFor="ga-message">Reason (the player sees this)</label>
          <div className="gc-suggestions">{REASONS.map((text) => <button key={text} type="button" onClick={() => setMessage(text)}>{text}</button>)}</div>
          <textarea id="ga-message" rows={2} maxLength={255} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Why is this request rejected?" />
          <div className="gc-actions">
            <button type="button" className="gc-btn" onClick={() => change(false)} disabled={busy}>Back</button>
            <button type="button" className="gc-btn is-no" onClick={() => send('reject', { message })} disabled={busy || message.trim().length < 3}>{busy ? 'Saving…' : 'Reject request'}</button>
          </div>
        </div>
      )}
      {!rejecting && request.status !== 'rejected' && (
        <form className="ga-login" onSubmit={(event) => { event.preventDefault(); if (loginReady && !busy) send(pending ? 'complete' : 'login', login) }}>
          <h3>{pending ? 'Game login for the player' : 'Send a new login'}</h3>
          <div className="ga-fields">{field('mobileId', 'Mobile ID')}{field('password', 'Password')}</div>
          <div className="gc-actions">
            {pending && <button type="button" className="gc-btn is-no" onClick={() => change(true)} disabled={busy}>Reject…</button>}
            <button type="submit" className="gc-btn is-ok" disabled={busy || !loginReady}>{busy ? 'Sending…' : pending ? '✓ Approve and send' : 'Send new login'}</button>
          </div>
          <p className="gc-muted gc-small">{pending ? 'Set the account up in the game first. The player gets a notification and sees this login on their home page.' : 'For a new password or a typing mistake. The player gets a notification.'}</p>
        </form>
      )}
      {error && <p className="gc-error" role="alert">{error}</p>}
    </Modal>
  )
}

function Requests() {
  const [filter, setFilter] = useState('pending')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)

  // `stale` is true once another list was chosen, so a slow answer can't replace it.
  const load = useCallback(async (stale = () => false) => {
    try {
      const loaded = await requestJson(`${API.Requests}?status=${filter}`, 'supervisor')
      if (!stale()) { setData(loaded); setError('') }
    } catch (problem) {
      if (!stale()) setError(problem.message)
    }
  }, [filter])
  useEffect(() => {
    let gone = false
    const read = () => load(() => gone)
    read()
    const interval = window.setInterval(read, 30000)
    return () => { gone = true; window.clearInterval(interval) }
  }, [load])

  const onDone = () => {
    load()
    notifyAuditLogUpdated()
    window.dispatchEvent(new Event(ACCOUNTS_CHANGED_EVENT))
  }

  return (
    <>
      <div className="gc-filters" role="tablist">
        {[['all', 'All'], ['pending', 'Pending'], ['completed', 'Approved'], ['rejected', 'Rejected']].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={filter === value} className={filter === value ? 'is-on' : ''} onClick={() => { if (filter !== value) { setFilter(value); setData(null) } }}>
            {label}{data ? ` (${data.counts[value]})` : ''}
          </button>
        ))}
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {!data && !error && <p className="gc-muted">Loading…</p>}
      {data?.requests.length === 0 && <p className="gc-muted">{filter === 'pending' ? 'No requests are waiting. 🎉' : 'No requests here yet.'}</p>}
      {data?.requests.length > 0 && (
        <table className="data-table gc-table">
          <thead><tr><th>Request</th><th>Player</th><th>Game</th><th>Account</th><th>Contact</th><th>Status</th><th /></tr></thead>
          <tbody>
            {data.requests.map((request) => (
              <tr key={request.id}>
                <td data-label="Request"><b>#{request.code}</b><small>{formatDateTime(request.createdAt)}</small></td>
                <td data-label="Player"><b>{request.player.name}</b><small>{request.player.phone}</small>{request.player.isWaiting && <small className="ga-waiting">Waiting for approval</small>}</td>
                <td data-label="Game">{request.game}</td>
                <td data-label="Account">{request.needs.length ? needLabels(request.needs).join(', ') : request.accountType === 'new' ? 'New' : 'Existing'}</td>
                <td data-label="Contact"><b>{request.fullName}</b><small>{request.phone}</small></td>
                <td data-label="Status"><StatusPill status={request.status} /></td>
                <td className="gc-view-cell"><button type="button" className="gc-btn" onClick={() => setOpen(request)}><Icon name="eye" /> View</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && <Details request={open} onClose={() => setOpen(null)} onDone={onDone} />}
    </>
  )
}

export function SupervisorGameAccountsPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="complete">Game Accounts</StaffTitle></div>
      <p className="gc-intro">Players asking for an account in a game, or for a lost ID or password. Set it up in the game, then approve it with the Mobile ID and password.</p>
      <section className="supervisor-audit-panel card-light gc-supervisor"><Requests /></section>
    </AppLayout>
  )
}
