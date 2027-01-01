import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { forgetRoomFeatures } from '../../roomFeatures'
import { CopyLink, roomLinkFor } from '../ui/RoomLinkBox'
import './SupervisorFeatures.css'
import { Icon } from '../ui/Icon'
import { StaffTitle, TilePicture } from '../ui/PageTitle'
import { changeRoom, longDate, openOwnerRoom, ownerRoomsChanged, passwordLinkFor, useOwnerRooms } from '../../ownerRooms'
import { typedRoomCode } from '../../roomCode'
import { GameroomRequests } from '../ui/GameroomRequests'

// The platform owner (Damian's master account) switches features on or off for each game
// room. The server checks every change; this page only shows the switches.

function token() {
  return window.localStorage.getItem('p4p_supervisor_token')
}

const PICTURE = {
  daily_missions: 'missions', game_credit: 'claim', game_accounts: 'games', birthday_freeplay: 'birthday', referrals: 'refer',
  promos: 'promos', daily_spin: 'spin', cashback: 'cashback', game_lounge: 'reports', community_feed: 'feed', support_chat: 'chat',
  live_chat: 'chat', group_chat: 'chat', leaderboard: 'trophy', monthly_board: 'trophy', welcome_month: 'tiers', gorilla_show: 'gorilla', diamond_show: 'tiers', free_games: 'games', disable_inactive: 'waiting',
}

function Switch({ checked, busy, disabled, label, onChange }) {
  return (
    <label className="room-feature-switch">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} aria-label={label} onChange={(event) => onChange(event.target.checked)} />
      <span aria-hidden="true" />
      <em>{busy ? '...' : checked ? 'On' : 'Off'}</em>
    </label>
  )
}

// The private link with which the room's master chooses a password. A new one can be made at
// any time, so nothing is lost when a link is.
function PasswordLink({ link }) {
  return (
    <div className="room-password-link">
      <span>Private password link</span>
      <CopyLink link={link} label="Copy password link" compact />
      <small>Send it only to the room&apos;s master. It works once, for 7 days.</small>
    </div>
  )
}

function RoomMaster({ room, passwordLink, busy, act }) {
  if (!room.master) return null
  return (
    <>
      <div className="room-control">
        <span className="room-feature-copy"><b>Master: {room.master.name}</b><small>Username: {room.master.username}</small></span>
        <button type="button" className="room-btn" disabled={busy} onClick={() => act(room, 'password-link')}><Icon name="lock" /> New password link</button>
      </div>
      {passwordLink && <PasswordLink link={passwordLink} />}
    </>
  )
}

// Freezing the room and deleting it.
function RoomControls({ room, busy, act }) {
  const [asking, setAsking] = useState('')
  const [code, setCode] = useState('')
  const run = async (action, body) => {
    if (await act(room, action, body)) { setAsking(''); setCode('') }
  }
  if (room.isHome) return null

  return (
    <div className="room-controls">
      {!room.deleteAfter && (
        <div className="room-control">
          <span className="room-feature-copy">
            <b>Freeze this room</b>
            <small>{room.isActive ? 'Players and staff cannot use it. Nothing is deleted.' : `Frozen since ${longDate(room.frozenAt)}. Deposits made while it is frozen earn nothing.`}</small>
          </span>
          <Switch checked={!room.isActive} disabled={busy} label={`Freeze ${room.name}`} onChange={(on) => (on ? setAsking('freeze') : run('unfreeze'))} />
        </div>
      )}
      {asking === 'freeze' && (
        <div className="room-ask" role="alertdialog" aria-label={`Freeze ${room.name}`}>
          <p>Freeze <b>{room.name}</b>? Its players and staff are signed out at once, and nothing can be earned or claimed until you unfreeze it.</p>
          <div><button type="button" className="room-btn is-main" disabled={busy} onClick={() => run('freeze')}>Yes, freeze</button><button type="button" className="room-btn" disabled={busy} onClick={() => setAsking('')}>Cancel</button></div>
        </div>
      )}

      {!room.isActive && !room.deleteAfter && asking !== 'delete' && (
        <div className="room-control">
          <span className="room-feature-copy"><b>Delete for good</b><small>Erased after 30 days. Until then you can undo it.</small></span>
          <button type="button" className="room-btn is-danger" disabled={busy} onClick={() => setAsking('delete')}><Icon name="trash" /> Delete</button>
        </div>
      )}
      {asking === 'delete' && !room.deleteAfter && (
        <form className="room-ask is-danger" onSubmit={(event) => { event.preventDefault(); run('delete', { roomCode: code }) }}>
          <p>After 30 days, <b>{room.name}</b> is erased with its players&apos; points, history and staff accounts. That cannot be undone.</p>
          <label>Type its game room ID to confirm<input inputMode="numeric" autoComplete="off" value={code} placeholder={room.roomCode} onChange={(event) => setCode(typedRoomCode(event.target.value))} /></label>
          <div><button type="submit" className="room-btn is-danger" disabled={busy || code !== room.roomCode}>Delete this room</button><button type="button" className="room-btn" disabled={busy} onClick={() => { setAsking(''); setCode('') }}>Cancel</button></div>
        </form>
      )}
      {room.deleteAfter && (
        <div className="room-ask is-danger">
          <p><b>{room.name}</b> will be erased for good on {longDate(room.deleteAfter)}. Until then it stays frozen.</p>
          <div><button type="button" className="room-btn is-main" disabled={busy} onClick={() => run('keep')}>Keep this room</button></div>
        </div>
      )}
    </div>
  )
}

// One line for each room; a tap opens it (Damian's design, 2026-12-28).
function RoomCard({ room, catalog: all, open, onToggle, saving, onSwitch, passwordLink, act, isCurrent, newId }) {
  // Some were made for one room only (server/roomFeatures.js).
  const catalog = all.filter((feature) => !feature.onlyRoom || feature.onlyRoom === room.id)
  const onCount = catalog.filter((feature) => room.features[feature.key]).length
  const state = room.deleteAfter ? 'Being deleted' : room.isActive ? '' : 'Frozen'
  return (
    <section className={`room-features${open ? ' is-open' : ''}${state ? ' is-frozen' : ''}`}>
      <h2>
        <button type="button" className="room-features-head" aria-expanded={open} aria-controls={`room-${room.id}`} onClick={onToggle}>
          <span className="room-features-icon" aria-hidden="true"><Icon name={state ? 'snow' : 'crown'} /></span>
          <span className="room-features-name"><b>{room.name}</b><small>Game room ID: {room.roomCode}</small></span>
          <span className="room-features-count">{state || `${onCount} of ${catalog.length} on`}</span>
          <Icon name="chevron-down" className="room-features-chevron" />
        </button>
      </h2>
      {open && (
        <div id={`room-${room.id}`} className="room-features-body">
          {passwordLink && room.id === newId && <p className="room-ready">Everything that gives points starts off. Work in this room to set it up, then switch on what you want.</p>}
          {!isCurrent && <button type="button" className="room-btn is-main room-open" disabled={Boolean(saving)} onClick={() => act(room, 'open')}>Work in this room <Icon name="arrowRight" /></button>}
          <div className="room-features-link">
            <span>Player sign-up link</span>
            <CopyLink link={roomLinkFor(room.roomCode)} compact />
          </div>
          <RoomMaster room={room} passwordLink={passwordLink} busy={Boolean(saving)} act={act} />
          <ul className="room-features-list">
            {catalog.map((feature) => {
              const on = Boolean(room.features[feature.key])
              return (
                <li key={feature.key} className={on ? '' : 'is-off'}>
                  <TilePicture name={PICTURE[feature.key] || 'features'} className="room-feature-picture" />
                  <span className="room-feature-copy">
                    <b>{feature.label}</b>
                    <small>{feature.description}</small>
                  </span>
                  <Switch checked={on} busy={saving === `${room.id}:${feature.key}`} disabled={Boolean(saving)} label={`${feature.label} for ${room.name}`} onChange={(next) => onSwitch(room, feature, next)} />
                </li>
              )
            })}
          </ul>
          <RoomControls room={room} busy={Boolean(saving)} act={act} />
        </div>
      )}
    </section>
  )
}

const EMPTY_ROOM = { name: '', roomCode: '', masterName: '', masterUsername: '', masterEmail: '' }

// Adds a client's game room with its own master supervisor, who chooses their own password
// with the private link shown on the room afterwards.
function NewRoomForm({ onCreated }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(EMPTY_ROOM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const change = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: name === 'roomCode' ? typedRoomCode(value) : value }))
  }

  const submit = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const response = await fetch(config.REST_API.Features.Rooms, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to create the game room.')
      setForm(EMPTY_ROOM)
      setOpen(false)
      onCreated(data.room, data.passwordToken)
      notifyAuditLogUpdated()
    } catch (createError) {
      setError(createError.message)
    } finally {
      setSaving(false)
    }
  }

  if (!open) {
    return (
      <button type="button" className="room-new-open" onClick={() => setOpen(true)}><span aria-hidden="true"><Icon name="plus" /></span> Add a game room</button>
    )
  }

  return (
    <form className="room-new" onSubmit={submit} noValidate>
      <h2>Add a game room</h2>
      {error && <p className="status-banner error" role="alert">{error}</p>}
      <div className="room-new-fields">
        <label>Game room name<input name="name" value={form.name} onChange={change} maxLength={120} autoComplete="off" required /></label>
        <label>Game room ID (7 digits)<input name="roomCode" inputMode="numeric" value={form.roomCode} onChange={change} autoComplete="off" required /></label>
        <label>Master supervisor&apos;s full name<input name="masterName" value={form.masterName} onChange={change} maxLength={255} autoComplete="off" required /></label>
        <label>Their username<input name="masterUsername" value={form.masterUsername} onChange={change} maxLength={100} autoComplete="off" required /></label>
        <label>Their email<input type="email" name="masterEmail" value={form.masterEmail} onChange={change} maxLength={255} autoComplete="off" required /></label>
      </div>
      <div className="room-new-actions">
        <button type="submit" className="room-btn is-main" disabled={saving}>{saving ? 'Creating...' : 'Create game room'}</button>
        <button type="button" className="room-btn" onClick={() => { setOpen(false); setError('') }} disabled={saving}>Cancel</button>
      </div>
    </form>
  )
}

function SupervisorFeatures() {
  const [state, setState] = useState({ loading: true, error: '', rooms: [], catalog: [] })
  const [saving, setSaving] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [openId, setOpenId] = useState(null)
  const [links, setLinks] = useState({})
  const [newId, setNewId] = useState(null)
  const { currentId } = useOwnerRooms(true)

  // The message sits at the bottom of the screen, so it shows wherever the page is scrolled.
  useEffect(() => {
    if (status.type !== 'success') return undefined
    const timer = window.setTimeout(() => setStatus({ type: '', message: '' }), 6000)
    return () => window.clearTimeout(timer)
  }, [status])

  const load = useCallback(async (signal) => {
    try {
      const response = await fetch(config.REST_API.Features.Rooms, { headers: { Authorization: `Bearer ${token()}` }, signal })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to load the game rooms.')
      setState({ loading: false, error: '', rooms: data.rooms || [], catalog: data.catalog || [] })
    } catch (error) {
      if (!signal?.aborted) setState({ loading: false, error: error.message, rooms: [], catalog: [] })
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  async function onSwitch(room, feature, enabled) {
    setSaving(`${room.id}:${feature.key}`)
    setStatus({ type: '', message: '' })
    try {
      const response = await fetch(config.REST_API.Features.Switch(room.id, feature.key), {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to change the feature.')
      setState((current) => ({
        ...current,
        rooms: current.rooms.map((item) => (item.id === room.id ? { ...item, features: data.features } : item)),
      }))
      setStatus({ type: 'success', message: `${feature.label} is now ${enabled ? 'on' : 'off'} for ${room.name}.` })
      forgetRoomFeatures()
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setSaving('')
    }
  }

  // Freezing, deleting, password links and opening a room. True when it worked.
  async function act(room, action, body) {
    setSaving(`${room.id}:${action}`)
    setStatus({ type: '', message: '' })
    try {
      if (action === 'open') {
        await openOwnerRoom(room.id)
        return true
      }
      const data = await changeRoom(room.id, action, body)
      setState((current) => ({ ...current, rooms: current.rooms.map((item) => (item.id === room.id ? { ...item, ...data.room } : item)) }))
      if (data.passwordToken) setLinks((current) => ({ ...current, [room.id]: passwordLinkFor(data.passwordToken) }))
      const said = {
        freeze: `${room.name} is frozen.`, unfreeze: `${room.name} is open again.`, keep: `${room.name} is kept. It is still frozen.`,
        delete: `${room.name} will be erased on ${data.room.deleteAfter ? longDate(data.room.deleteAfter) : 'its day'}.`,
      }[action]
      if (said) setStatus({ type: 'success', message: said })
      ownerRoomsChanged()
      notifyAuditLogUpdated()
      return true
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
      return false
    } finally {
      if (action !== 'open') setSaving('')
    }
  }

  const onCreated = (room, passwordToken) => {
    setState((current) => ({ ...current, rooms: [...current.rooms, room] }))
    setLinks((current) => ({ ...current, [room.id]: passwordLinkFor(passwordToken) }))
    setOpenId(room.id)
    setNewId(room.id)
    setStatus({ type: 'success', message: `${room.name} is ready. Send its master the password link.` })
    window.setTimeout(() => document.getElementById(`room-${room.id}`)?.parentElement.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
    ownerRoomsChanged()
  }

  if (state.loading) return <p role="status">Loading game rooms...</p>
  if (state.error) return <p className="status-banner error" role="alert">{state.error}</p>

  return (
    <div className="room-features-page">
      <p className="room-features-intro">
        Tap a room to open it. A switched-off feature disappears for that room&apos;s players and staff;
        nothing is deleted.
      </p>
      {status.message && (
        <p className={`status-banner room-status ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</p>
      )}
      <GameroomRequests onApproved={onCreated} />
      {state.rooms.map((room) => (
        <RoomCard
          key={room.id}
          room={room}
          catalog={state.catalog}
          open={openId === room.id}
          onToggle={() => setOpenId((current) => (current === room.id ? null : room.id))}
          saving={saving}
          onSwitch={onSwitch}
          passwordLink={links[room.id]}
          act={act}
          isCurrent={currentId === room.id}
          newId={newId}
        />
      ))}
      <NewRoomForm onCreated={onCreated} />
    </div>
  )
}

export function SupervisorFeaturesPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="features">Game Room Features</StaffTitle></div>
      <SupervisorFeatures />
    </AppLayout>
  )
}
