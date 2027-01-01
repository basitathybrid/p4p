import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import config from '../../config'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { initials } from '../../initials'
import { useRefreshes } from '../../live'
import { isPlayerId, missingIds, shownPhone } from '../../memberApproval'
import { mayUse, useStaffAccess } from '../../staffAccess'
import { inRoom, pickRoom, useStaffRooms } from '../../staffRooms'
import { formatSupportWaiting } from '../../supportChat'
import { useOpenPlayer } from '../../useNumbers'
import { AppLayout } from '../layout/AppLayout'
import { ApprovedMembersFile } from '../ui/ApprovedMembersFile'
import { CopyButton } from '../ui/CopyButton'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import { PhoneChangeRequests } from '../ui/PhoneChangeRequests'
import { PlayerWorkSwitch } from '../ui/PlayerWorkSwitch'
import { ReviewButton, ReviewField, ReviewPlayer } from '../ui/ReviewSheet'
import { RoomTabs } from '../ui/RoomTabs'
import { StaffSearch } from '../ui/StaffSearch'
import { formatDateTime, Modal, requestJson } from './GameCredit'
import './MembersApproval.css'

// Members Approval works like the Game Credit requests (Damian, 2027-01-01): game rooms on top, then Pending,
// Approved and Rejected, a search, and "Approve" on every row. What is missing is typed in the row itself.
const API = config.REST_API.MemberApprovals
const TABS = [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']]
const STEP = 30 // rows at a time
const loadRooms = () => requestJson(API.Rooms, 'supervisor')
const keyOf = (player) => `${player.room.id}:${player.phone}`

const dayAndTime = (value) => {
  const at = new Date(value)
  return `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}

// Saves what staff typed, then records the decision.
async function decide(player, decision, changes = {}) {
  if (Object.keys(changes).length) await requestJson(inRoom(API.One(player.phone), player.room.id), 'supervisor', { method: 'PATCH', body: JSON.stringify(changes) })
  return requestJson(inRoom(API.Decision(player.phone), player.room.id), 'supervisor', { method: 'POST', body: JSON.stringify({ decision }) })
}

function PlayerRow({ player, withRoom, busy, onDecide, onOpen, onReject }) {
  const [asking, setAsking] = useState(false)
  const [menu, setMenu] = useState(false)
  const [typed, setTyped] = useState({})
  const missing = missingIds(player)
  const ids = { ...player, ...typed }
  const ready = missingIds(ids).length === 0
  const choose = (work) => { setMenu(false); work(player) }
  const box = (name, label, extra) => (
    <label><span>{label}</span><input value={ids[name] || ''} disabled={busy} autoCapitalize="off" autoComplete="off" onChange={(event) => setTyped({ ...typed, [name]: event.target.value })} {...extra} /></label>
  )
  const approve = (event) => { event.preventDefault(); if (ready) onDecide(player, 'approved', typed) }
  return (
    <li className="gc-request ma-request">
      <span className="person-mark" aria-hidden="true">{initials(player.name)}</span>
      <b className="gc-request-name">{player.name || 'No name yet'}</b>
      <div className="gc-request-more" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false) }} onKeyDown={(event) => { if (event.key === 'Escape') setMenu(false) }}>
        <button type="button" aria-expanded={menu} aria-label={`More for ${player.name}`} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
        {menu && <div className="gc-request-menu">
          <button type="button" onClick={() => choose(onOpen)}><Icon name="eye" />View details</button>
          <button type="button" className="is-no" onClick={() => choose(onReject)}><Icon name="x" />Reject</button>
        </div>}
      </div>
      <div className="gc-request-who">
        <span className="gc-id">
          <span className="gc-mobile-id">Mobile ID&nbsp;{player.playerMobileId ? <><span className="gc-copyable">{player.playerMobileId}</span><CopyButton text={player.playerMobileId} /></> : <em className="ma-none">not given</em>}</span>
          <span className="gc-mobile-id">Player ID&nbsp;{player.playerId ? <><span className="gc-copyable">{player.playerId}</span><CopyButton text={String(player.playerId)} label="Player ID" /></> : <em className="ma-none">not given</em>}</span>
        </span>
        <small>{shownPhone(player.phone)} · {dayAndTime(player.submittedAt)}{player.detailsSentAt && <> · <b className="ma-sent">✓ Details sent</b></>}</small>
        {withRoom && <small><em>{player.room.name}</em></small>}
      </div>
      {asking && missing.length > 0 ? (
        <form className="ma-ask" onSubmit={approve}>
          {withRoom && <p>Approve for <em>{player.room.name}</em></p>}
          <div>
            {missing.includes('playerMobileId') && box('playerMobileId', 'Mobile ID', { maxLength: 100, autoFocus: true })}
            {missing.includes('playerId') && box('playerId', 'Player ID (7 digits)', { inputMode: 'numeric', maxLength: 7, autoFocus: !missing.includes('playerMobileId') })}
          </div>
          <div>
            <button type="button" className="gc-ask-no" disabled={busy} onClick={() => { setAsking(false); setTyped({}) }}>Cancel</button>
            <button type="submit" className="gc-complete" disabled={busy || !ready}><Icon name="check" />{busy ? 'Saving…' : 'Approve'}</button>
          </div>
        </form>
      ) : (
        <div className="gc-request-foot">
          <span className="gc-wait"><Icon name="pending" />{player.waitingSeconds < 60 ? 'New' : formatSupportWaiting(player.waitingSeconds)}</span>
          {asking ? (
            <span className="gc-ask">
              <span>{withRoom ? <>Approve for <em>{player.room.name}</em>?</> : 'Approve this player?'}</span>
              <button type="button" className="gc-ask-no" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
              <button type="button" className="gc-complete" disabled={busy} onClick={() => onDecide(player, 'approved')}>{busy ? 'Saving…' : 'Yes'}</button>
            </span>
          ) : <button type="button" className="gc-complete" disabled={busy} onClick={() => setAsking(true)}><Icon name="check" />Approve</button>}
        </div>
      )}
    </li>
  )
}

function DecidedList({ players, withRoom, rejected, onOpen }) {
  return (
    <div className="gc-done-list ma-done-list">
      <div className="gc-done-head" aria-hidden="true"><span>Player</span><span>Player ID</span><span>Mobile ID</span><span>Date &amp; time</span></div>
      <ul>
        {players.map((player) => {
          const at = player.reviewedAt ? new Date(player.reviewedAt) : null
          return (
            <li key={keyOf(player)}>
              <button type="button" onClick={() => onOpen(player)} aria-label={`${player.name}, ${rejected ? 'rejected' : 'approved'}${at ? ` ${formatDateTime(at)}` : ''}. Open details`}>
                <span className="gc-done-name"><i className={rejected ? 'is-no' : ''}><Icon name={rejected ? 'x' : 'check'} /></i><b>{player.name || '—'}{withRoom && <small>{player.room.name}</small>}</b></span>
                <span className="gc-done-amount">{player.playerId || '—'}</span>
                <span className="gc-done-id">{player.playerMobileId || '—'}</span>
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

// Everything about one application. While the player waits, staff can correct it before they decide.
function PlayerDetails({ player: first, rejecting, onClose, onDecided, onSaved, openPlayer }) {
  const [player, setPlayer] = useState(first)
  const [typed, setTyped] = useState({})
  const [asking, setAsking] = useState(rejecting)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState({ tone: '', text: '' })
  const url = inRoom(API.One(first.phone), first.room.id)
  // The newest details, and a line in the audit log that they were opened.
  useEffect(() => {
    let open = true
    requestJson(url, 'supervisor').then((data) => { if (open) { setPlayer((now) => ({ ...now, ...data.application })); notifyAuditLogUpdated() } })
      .catch((error) => { if (open) setNotice({ tone: 'error', text: error.message }) })
    return () => { open = false }
  }, [url])
  const waiting = player.status === 'pending_review'
  const shown = { ...player, ...typed }
  const changes = Object.fromEntries(Object.entries(typed).filter(([name, value]) => value !== String(player[name] ?? '')))
  const changed = Object.keys(changes).length > 0
  const ready = missingIds(shown).length === 0
  const run = async (work) => {
    setBusy(true)
    setNotice({ tone: '', text: '' })
    try { await work() } catch (error) { setNotice({ tone: 'error', text: error.message }); setBusy(false) }
  }
  const finish = (decision) => run(async () => { await decide(player, decision, decision === 'approved' ? changes : {}); onDecided(player, decision); onClose() })
  const save = () => run(async () => {
    const data = await requestJson(url, 'supervisor', { method: 'PATCH', body: JSON.stringify(changes) })
    setPlayer({ ...player, ...data.application })
    setTyped({})
    setNotice({ tone: 'success', text: 'Changes saved.' })
    setBusy(false)
    onSaved()
  })
  const field = (name, icon, label, extra) => <ReviewField icon={icon} label={label} value={shown[name]} {...extra} input={waiting ? { name, value: shown[name] ?? '', disabled: busy, onChange: (event) => setTyped({ ...typed, [name]: event.target.value }), ...extra?.input } : undefined} />
  return (
    <Modal label="Application details" onClose={onClose}>
      <div className="gc-modal-head">
        <h2>Application details</h2>
        <button type="button" className="gc-close" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <div className="rv ma-details"><div className="rv-body">
        <ReviewPlayer name={shown.name} phone={shownPhone(player.phone)} status={player.status} />
        {field('name', 'user', 'Name')}
        {field('email', 'mail', 'Email Address', { input: { type: 'email' } })}
        {field('playerMobileId', 'card', 'Mobile ID')}
        {field('playerId', 'hash', 'Player ID', { input: { inputMode: 'numeric', maxLength: 7, className: 'is-key' }, error: waiting && shown.playerId && !isPlayerId(shown.playerId) ? '7 digits' : '' })}
        <div className="rv-pair">
          <ReviewField icon="layers" label="Gameroom" value={first.room.name} />
          <ReviewField icon="clock" label="Signed up" value={player.submittedAt ? dayAndTime(player.submittedAt) : ''} />
        </div>
        {!waiting && <div className="rv-pair">
          <ReviewField icon="shield" label={player.status === 'rejected' ? 'Rejected' : 'Approved'} value={player.reviewedAt ? dayAndTime(player.reviewedAt) : ''} />
          <ReviewField icon="user" label="By" value={player.reviewer || player.review?.reviewer} />
        </div>}
        <details className="rv-more">
          <summary><Icon name="link" /> Facebook, Instagram, Telegram <Icon name="chevron-down" /></summary>
          <div className="rv-more-body">{field('facebook', 'facebook', 'Facebook Link')}{field('instagram', 'instagram', 'Instagram Handle')}{field('telegram', 'telegram', 'Telegram ID')}</div>
        </details>
        {notice.text && <p className={`status-banner ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}</p>}
        {waiting && (asking ? (
          <div className="ma-sure" role="group" aria-label="Reject this player">
            <p>Reject <b>{player.name}</b>? They cannot use {first.room.name}.</p>
            <div className="gc-actions">
              <button type="button" className="gc-btn" disabled={busy} onClick={() => setAsking(false)}>Back</button>
              <button type="button" className="gc-btn is-no" disabled={busy} onClick={() => finish('rejected')}>{busy ? 'Saving…' : 'Yes, reject'}</button>
            </div>
          </div>
        ) : <>
          {!ready && <p className="ma-hint">To approve, fill in the Mobile ID and the 7-digit Player ID.</p>}
          <div className="rv-buttons">
            <ReviewButton tone="yes" icon="check" disabled={busy || !ready} onClick={() => finish('approved')}>Approve</ReviewButton>
            <ReviewButton tone="no" icon="x" disabled={busy} onClick={() => setAsking(true)}>Reject</ReviewButton>
          </div>
          {changed && <button type="button" className="gc-secondary ma-wide" disabled={busy} onClick={save}>Save changes only</button>}
        </>)}
        {player.status === 'approved' && openPlayer && <button type="button" className="gc-secondary ma-wide" onClick={() => openPlayer(player.phone)}>Open Player Details</button>}
      </div></div>
    </Modal>
  )
}

function Applications({ role, rooms: staff }) {
  const { rooms, reload, choose } = staff
  const room = pickRoom(rooms, staff.asked, staff.ownRoomId)
  const access = useStaffAccess()
  const openPlayer = useOpenPlayer()
  const refreshes = useRefreshes()
  const [address, setAddress] = useSearchParams()
  const [filter, setFilter] = useState('pending')
  const [search, setSearch] = useState('')
  const [asked, setAsked] = useState('')
  const [answer, setAnswer] = useState(null)
  const [limit, setLimit] = useState(STEP)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [missed, setMissed] = useState('') // why the player of an alert did not open
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => setAsked(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  const url = room ? inRoom(`${API.List}?status=${filter}${asked ? `&q=${encodeURIComponent(asked)}` : ''}`, room) : null
  const wanted = useRef(url)
  wanted.current = url
  const load = useCallback(async () => {
    if (!url) return
    try {
      const data = await requestJson(url, 'supervisor')
      if (wanted.current !== url) return // another room, tab or search was chosen meanwhile
      setAnswer({ url, ...data })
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

  // An alert, or the scanner, opens one player: ?application=phone&room=3. Without a room it is the person's own,
  // never the one that was open last: the same number may wait there too. useStaffRooms takes the room out first.
  const alertRoom = useRef(null)
  const linked = address.get('application')
  const linkedRoom = address.get('room')
  useEffect(() => {
    if (linked && linkedRoom) alertRoom.current = linkedRoom
    if (!linked || linkedRoom || !staff.ready) return
    setAddress((now) => { const next = new URLSearchParams(now); next.delete('application'); return next }, { replace: true })
    const at = rooms.find((item) => item.id === Number(alertRoom.current || staff.ownRoomId))
    alertRoom.current = null
    if (!at) { setMissed('This player signed up in a game room you cannot open.'); return }
    setMissed('')
    choose(at.id)
    requestJson(inRoom(API.One(linked), at.id), 'supervisor')
      .then(({ application }) => (application.status === 'left' ? setMissed('This player has left the game room.') : setOpen({ player: { ...application, room: { id: at.id, name: at.name } } })))
      .catch((problem) => setMissed(problem.message))
  }, [linked, linkedRoom, staff.ready, staff.ownRoomId, rooms, choose, setAddress])

  // Never the last room's players under the next room's name.
  const data = answer?.url === url ? answer : null
  const changed = () => { load(); reload(); notifyAuditLogUpdated() }
  const onDecided = (player, decision) => {
    setDone(`${player.name || 'The player'} was ${decision} in ${player.room.name}.`)
    changed()
    notifyCustomerStatusUpdated()
  }
  const onDecide = async (player, decision, changes) => {
    setBusy(keyOf(player))
    setError('')
    setDone('')
    setMissed('')
    try { await decide(player, decision, changes); onDecided(player, decision) } catch (problem) { setError(problem.message); load() } finally { setBusy('') }
  }

  const withRoom = room === 'all'
  const current = rooms.find((item) => item.id === room)
  const pending = data ? data.counts.pending : withRoom ? rooms.reduce((sum, item) => sum + item.count, 0) : current?.count
  const total = data ? (asked ? data.applications.length : Math.max(data.counts[filter] || 0, data.applications.length)) : 0
  const rows = data?.applications.slice(0, limit) || []
  const mayOpenDetails = (player) => player.room.id === staff.ownRoomId && (role === 'supervisor' || mayUse(access, 'players'))
  return (
    <>
      <RoomTabs rooms={rooms} value={room} onChoose={staff.choose} total={(count) => `${count} pending`} hint="Badges show players who wait" />
      {(current || withRoom) && <div className="room-name"><h2>{withRoom ? 'All rooms' : current.name}</h2>{current && <span className={`room-live${current.live ? '' : ' is-closed'}`}>{current.live ? 'Live' : 'Closed'}</span>}</div>}
      {role === 'supervisor' && <div className="staff-segments" role="tablist">
        {TABS.map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={filter === value} onClick={() => { setFilter(value); setDone('') }}>{label}{value === 'pending' && pending > 0 && <b>{pending}</b>}</button>
        ))}
      </div>}
      <StaffSearch value={search} onChange={setSearch} label="Search name, phone or ID" />
      {filter === 'pending' && <p className="gc-tip">Check the player, then approve. Missing IDs can be typed right here.</p>}
      {done && <div className="status-banner success" role="status">{done}</div>}
      {missed && <div className="status-banner info" role="status">{missed}</div>}
      {(error || staff.error) && <div className="status-banner error" role="alert">{error || staff.error}</div>}
      {!data && !error && !staff.error && <p className="gc-muted">Loading…</p>}
      {data && !rows.length && <p className="gc-muted">{asked ? `Nothing found for “${asked}”.` : filter === 'pending' ? 'No players are waiting. 🎉' : 'No players here yet.'}</p>}
      {rows.length > 0 && (filter === 'pending'
        ? <ul className="gc-requests">{rows.map((player) => <PlayerRow key={keyOf(player)} player={player} withRoom={withRoom} busy={busy === keyOf(player)} onDecide={onDecide} onOpen={(item) => setOpen({ player: item })} onReject={(item) => setOpen({ player: item, rejecting: true })} />)}</ul>
        : <DecidedList players={rows} withRoom={withRoom} rejected={filter === 'rejected'} onOpen={(item) => setOpen({ player: item })} />)}
      {rows.length > 0 && <p className="gc-showing" role="status">Showing {rows.length} of {total} {filter} {total === 1 ? 'player' : 'players'}</p>}
      {data && data.applications.length > limit && <button type="button" className="gc-secondary gc-show-more" onClick={() => setLimit(limit + STEP)}>Show more</button>}
      {filter === 'approved' && role === 'supervisor' && room === staff.ownRoomId && <ApprovedMembersFile />}
      {open && <PlayerDetails key={keyOf(open.player)} player={open.player} rejecting={Boolean(open.rejecting)} onClose={() => setOpen(null)} onDecided={onDecided} onSaved={changed} openPlayer={mayOpenDetails(open.player) ? openPlayer : null} />}
    </>
  )
}

function ApprovalsList({ role }) {
  const rooms = useStaffRooms('supervisor', 'approvals', loadRooms)
  return (
    <>
      <div className="page-header compact gc-page-header has-role"><StaffTitle picture="approvals">Members Approval</StaffTitle>{rooms.title && <span className="staff-role-pill">{rooms.title}</span>}</div>
      <PlayerWorkSwitch role={role} page="approvals" room={pickRoom(rooms.rooms, rooms.asked, rooms.ownRoomId)} />
      <p className="gc-intro">{rooms.rooms.length > 1 ? 'Approve new players by gameroom.' : 'Approve your new players.'}</p>
      <PhoneChangesFor role={role} />
      <section className="supervisor-audit-panel card-light gc-supervisor"><Applications role={role} rooms={rooms} /></section>
    </>
  )
}

function PhoneChangesFor({ role, alone = false }) {
  const access = useStaffAccess()
  return (role === 'supervisor' || mayUse(access, 'phone_changes')) && <PhoneChangeRequests alone={alone} />
}

// The same page for a supervisor and for a basic user who may approve, or who only answers phone number changes.
function ApprovalsPage({ role }) {
  const access = useStaffAccess()
  return (
    <AppLayout route={role}>
      {role === 'supervisor' || mayUse(access, 'approve_players') ? <ApprovalsList role={role} /> : (
        <>
          <div className="page-header compact gc-page-header"><StaffTitle picture="approvals">Members Approval</StaffTitle></div>
          <PhoneChangesFor role={role} alone />
        </>
      )}
    </AppLayout>
  )
}

export const SupervisorApprovalsPage = () => <ApprovalsPage role="supervisor" />
export const BasicApprovalsPage = () => <ApprovalsPage role="basic" />
