import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { needLabels } from '../../accountNeeds'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { initials } from '../../initials'
import { useRefreshes } from '../../live'
import { shownPhone } from '../../memberApproval'
import { inRoom, pickRoom, useStaffRooms } from '../../staffRooms'
import { formatSupportWaiting } from '../../supportChat'
import { ACCOUNTS_CHANGED_EVENT } from '../../waitingNumbers'
import { AppLayout } from '../layout/AppLayout'
import { CopyButton } from '../ui/CopyButton'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import { PlayerWorkSwitch } from '../ui/PlayerWorkSwitch'
import { RoomTabs } from '../ui/RoomTabs'
import { StaffSearch } from '../ui/StaffSearch'
import './MembersApproval.css'
import './SupervisorGameAccounts.css'
import { formatDateTime, Modal, requestJson, StatusPill } from './GameCredit'

// Game Accounts works like Game Credit and Members Approval: game rooms on top, then Pending, Approved and
// Rejected, a search, and the login typed and sent in the row itself.
const API = config.REST_API.GameAccounts
const TABS = [['pending', 'Pending'], ['completed', 'Approved'], ['rejected', 'Rejected']]
const STEP = 30 // rows at a time
const loadRooms = () => requestJson(API.Rooms, 'supervisor')
const TYPES = { new: 'New account', existing: 'Existing account (add / recover)' }
const REASONS = ['We could not reach you', 'Account not found', 'Duplicate request']

// Always in the request's own game room: the server finds it in no other.
const answer = (request, action, body) => requestJson(inRoom(API.Finish(request.id, action), request.room.id), 'supervisor', { method: 'POST', body: JSON.stringify(body) })
const wantedOf = (request) => (request.needs.length ? needLabels(request.needs).join(', ') : request.accountType === 'new' ? 'New account' : 'Existing account')
const isReady = (login) => Boolean(login.mobileId.trim() && login.password.trim())

function Details({ request, startRejecting, onClose, onDone }) {
  const [rejecting, setRejecting] = useState(startRejecting)
  const [login, setLogin] = useState({ mobileId: request.mobileId || '', password: '' })
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = request.status === 'pending'

  const send = async (action, body) => {
    setBusy(true)
    setError('')
    try {
      await answer(request, action, body)
      onDone(request, action)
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
  const loginReady = isReady(login)

  return (
    <Modal label="Game account request" onClose={onClose}>
      <div className="gc-modal-head">
        <h2>Game account request</h2>
        <button type="button" className="gc-close" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <div className="gc-player-row">
        <div><b>{request.player.name}</b><span>{shownPhone(request.player.phone)}</span>{request.player.isWaiting && <span className="ga-waiting">Waiting for approval</span>}</div>
        <div className="gc-right"><span>Request ID</span><b>#{request.code}</b></div>
      </div>
      <dl className="gc-kv">
        <div><dt>Gameroom</dt><dd>{request.room.name}</dd></div>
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

function RequestRow({ request, withRoom, busy, onSend, onOpen, onReject }) {
  const [asking, setAsking] = useState(false)
  const [menu, setMenu] = useState(false)
  const [login, setLogin] = useState({ mobileId: '', password: '' })
  const { player } = request
  const ready = isReady(login)
  const choose = (work) => { setMenu(false); work(request) }
  const box = (name, label, extra) => (
    <label><span>{label}</span><input value={login[name]} disabled={busy} autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck="false" onChange={(event) => setLogin({ ...login, [name]: event.target.value })} {...extra} /></label>
  )
  const send = (event) => { event.preventDefault(); if (ready && !busy) onSend(request, login) }
  return (
    <li className="gc-request ma-request ga-request">
      <span className="person-mark" aria-hidden="true">{initials(player.name)}</span>
      <b className="gc-request-name">{player.name}</b>
      <div className="gc-request-more" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false) }} onKeyDown={(event) => { if (event.key === 'Escape') setMenu(false) }}>
        <button type="button" aria-expanded={menu} aria-label={`More for ${player.name}`} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
        {menu && <div className="gc-request-menu">
          <button type="button" onClick={() => choose(onOpen)}><Icon name="eye" />View details</button>
          <button type="button" className="is-no" onClick={() => choose(onReject)}><Icon name="x" />Reject</button>
        </div>}
      </div>
      <div className="gc-request-who">
        <span className="ga-want"><b>{request.game}</b> · {wantedOf(request)}</span>
        <small>{shownPhone(player.phone)} · #{request.code}{player.isWaiting && <> · <span className="ga-waiting">Not approved as member yet</span></>}</small>
        {request.note && <small>“{request.note}”</small>}
        {withRoom && <small><em>{request.room.name}</em></small>}
      </div>
      {asking ? (
        <form className="ma-ask" onSubmit={send}>
          <p>{request.game} login for {player.name}{withRoom && <>, <em>{request.room.name}</em></>}</p>
          <div>{box('mobileId', 'Mobile ID', { maxLength: 64, autoFocus: true })}{box('password', 'Password', { maxLength: 100 })}</div>
          <div>
            <button type="button" className="gc-ask-no" disabled={busy} onClick={() => { setAsking(false); setLogin({ mobileId: '', password: '' }) }}>Cancel</button>
            <button type="submit" className="gc-complete" disabled={busy || !ready}><Icon name="check" />{busy ? 'Sending…' : 'Approve & send'}</button>
          </div>
        </form>
      ) : (
        <div className="gc-request-foot">
          <span className="gc-wait"><Icon name="pending" />{request.waitingSeconds < 60 ? 'New' : formatSupportWaiting(request.waitingSeconds)}</span>
          <button type="button" className="gc-complete" disabled={busy} onClick={() => setAsking(true)}><Icon name="send" />Send login</button>
        </div>
      )}
    </li>
  )
}

function AnsweredList({ requests, withRoom, rejected, onOpen }) {
  return (
    <div className="gc-done-list ma-done-list ga-done-list">
      <div className="gc-done-head" aria-hidden="true"><span>Player</span><span>Game</span><span>{rejected ? 'Reason' : 'Mobile ID'}</span><span>Date &amp; time</span></div>
      <ul>
        {requests.map((request) => {
          const at = request.processedAt ? new Date(request.processedAt) : null
          return (
            <li key={request.id}>
              <button type="button" onClick={() => onOpen(request)} aria-label={`${request.player.name}, ${request.game}, ${rejected ? 'rejected' : 'approved'}${at ? ` ${formatDateTime(at)}` : ''}. Open details`}>
                <span className="gc-done-name"><i className={rejected ? 'is-no' : ''}><Icon name={rejected ? 'x' : 'check'} /></i><b>{request.player.name}{withRoom && <small>{request.room.name}</small>}</b></span>
                <span className="gc-done-amount">{request.game}</span>
                <span className="gc-done-id">{(rejected ? request.message : request.mobileId) || '—'}</span>
                <span className="gc-done-when">{at ? <>
                  <span><Icon name="calendar" />{at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                  <span><Icon name="pending" />{at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
                </> : '—'}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const DONE = { complete: 'The login was sent to', login: 'The new login was sent to', reject: 'The request was rejected for' }

function Requests({ staff, room }) {
  const { rooms, reload } = staff
  const refreshes = useRefreshes()
  const [filter, setFilter] = useState('pending')
  const [search, setSearch] = useState('')
  const [asked, setAsked] = useState('')
  const [loaded, setLoaded] = useState(null)
  const [limit, setLimit] = useState(STEP)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState(0)

  useEffect(() => {
    const timer = window.setTimeout(() => setAsked(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  const url = room ? inRoom(`${API.Requests}?status=${filter}${asked ? `&q=${encodeURIComponent(asked)}` : ''}`, room) : null
  const wanted = useRef(url)
  wanted.current = url
  const load = useCallback(async () => {
    if (!url) return
    try {
      const data = await requestJson(url, 'supervisor')
      if (wanted.current !== url) return // another room, tab or search was chosen meanwhile
      setLoaded({ url, ...data })
      setError('')
    } catch (problem) {
      if (wanted.current === url) setError(problem.message)
    }
  }, [url])
  useEffect(() => { setLimit(STEP); setError('') }, [url])
  useEffect(() => {
    load()
    const interval = window.setInterval(() => { if (!document.hidden) { load(); reload() } }, 30000)
    return () => window.clearInterval(interval)
  }, [load, reload, refreshes])

  const onDone = (request, action) => {
    setDone(`${DONE[action]} ${request.player.name} (${request.game}, ${request.room.name}).`)
    load()
    reload()
    notifyAuditLogUpdated()
    window.dispatchEvent(new Event(ACCOUNTS_CHANGED_EVENT))
  }
  const onSend = async (request, login) => {
    setBusy(request.id)
    setError('')
    setDone('')
    try { await answer(request, 'complete', login); onDone(request, 'complete') } catch (problem) { await load(); setError(problem.message) } finally { setBusy(0) }
  }

  // Never the last room's requests under the next room's name.
  const data = loaded?.url === url ? loaded : null
  const withRoom = room === 'all'
  const current = rooms.find((item) => item.id === room)
  const pending = data ? data.counts.pending : withRoom ? rooms.reduce((sum, item) => sum + item.count, 0) : current?.count
  const total = data ? (asked ? data.requests.length : Math.max(data.counts[filter] || 0, data.requests.length)) : 0
  const rows = data?.requests.slice(0, limit) || []
  const openOne = (request) => setOpen({ request })
  return (
    <>
      <RoomTabs rooms={rooms} value={room} onChoose={(next) => { setDone(''); staff.choose(next) }} total={(count) => `${count} pending`} hint="Badges show requests that wait" />
      {(current || withRoom) && <div className="room-name"><h2>{withRoom ? 'All rooms' : current.name}</h2>{current && <span className={`room-live${current.live ? '' : ' is-closed'}`}>{current.live ? 'Live' : 'Closed'}</span>}</div>}
      <div className="staff-segments" role="tablist">
        {TABS.map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={filter === value} onClick={() => { setFilter(value); setDone('') }}>{label}{value === 'pending' && pending > 0 && <b>{pending}</b>}</button>
        ))}
      </div>
      <StaffSearch value={search} onChange={setSearch} label="Search name, phone or ID" />
      {filter === 'pending' && <p className="gc-tip">Set the account up in the game, then send the Mobile ID and password.</p>}
      {done && <div className="status-banner success" role="status">{done}</div>}
      {(error || staff.error) && <div className="status-banner error" role="alert">{error || staff.error}</div>}
      {!data && !error && !staff.error && <p className="gc-muted">Loading…</p>}
      {data && !rows.length && <p className="gc-muted">{asked ? `Nothing found for “${asked}”.` : filter === 'pending' ? 'No requests are waiting. 🎉' : 'No requests here yet.'}</p>}
      {rows.length > 0 && (filter === 'pending'
        ? <ul className="gc-requests">{rows.map((request) => <RequestRow key={request.id} request={request} withRoom={withRoom} busy={busy === request.id} onSend={onSend} onOpen={openOne} onReject={(item) => setOpen({ request: item, rejecting: true })} />)}</ul>
        : <AnsweredList requests={rows} withRoom={withRoom} rejected={filter === 'rejected'} onOpen={openOne} />)}
      {rows.length > 0 && <p className="gc-showing" role="status">Showing {rows.length} of {total} {total === 1 ? 'request' : 'requests'}</p>}
      {data && data.requests.length > limit && <button type="button" className="gc-secondary gc-show-more" onClick={() => setLimit(limit + STEP)}>Show more</button>}
      {open && <Details key={open.request.id} request={open.request} startRejecting={Boolean(open.rejecting)} onClose={() => setOpen(null)} onDone={onDone} />}
    </>
  )
}

function GameAccounts({ role }) {
  const staff = useStaffRooms('supervisor', 'accounts', loadRooms)
  const room = pickRoom(staff.rooms, staff.asked, staff.ownRoomId)
  return (
    <>
      <div className="page-header compact gc-page-header has-role"><StaffTitle picture="complete">Game Accounts</StaffTitle>{staff.title && <span className="staff-role-pill">{staff.title}</span>}</div>
      <PlayerWorkSwitch role={role} page="game-accounts" room={room} />
      <p className="gc-intro">{staff.rooms.length > 1 ? 'Send players their game login, by gameroom.' : 'Send players their game login.'}</p>
      <section className="supervisor-audit-panel card-light gc-supervisor"><Requests staff={staff} room={room} /></section>
    </>
  )
}

export const SupervisorGameAccountsPage = ({ role = 'supervisor' }) => <AppLayout route={role}><GameAccounts role={role} /></AppLayout>
