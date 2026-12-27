import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { forgetRoomFeatures } from '../../roomFeatures'
import { CopyLink, roomLinkFor } from '../ui/RoomLinkBox'
import './SupervisorFeatures.css'
import { StaffTitle } from '../ui/PageTitle'
import { typedRoomCode } from '../../roomCode'

// The platform owner (Damian's master account) switches features on or off for each game
// room. The server checks every change; this page only shows the switches.

function token() {
  return window.localStorage.getItem('p4p_supervisor_token')
}

function RoomCard({ room, catalog, saving, onSwitch }) {
  const onCount = catalog.filter((feature) => room.features[feature.key]).length
  return (
    <section className="room-features" aria-labelledby={`room-${room.id}-name`}>
      <header className="room-features-head">
        <div>
          <h2 id={`room-${room.id}-name`}>{room.name}</h2>
          <p>Game room ID {room.roomCode}</p>
        </div>
        <span className="room-features-count">{onCount} of {catalog.length} on</span>
      </header>
      <div className="room-features-link">
        <span>Player sign-up link</span>
        <CopyLink link={roomLinkFor(room.roomCode)} />
      </div>
      <ul className="room-features-list">
        {catalog.map((feature) => {
          const on = Boolean(room.features[feature.key])
          const busy = saving === `${room.id}:${feature.key}`
          return (
            <li key={feature.key} className={on ? '' : 'is-off'}>
              <span className="room-feature-copy">
                <b>{feature.label}</b>
                <small>{feature.description}</small>
              </span>
              <label className="room-feature-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={on}
                  disabled={Boolean(saving)}
                  aria-label={`${feature.label} for ${room.name}`}
                  onChange={(event) => onSwitch(room, feature, event.target.checked)}
                />
                <span aria-hidden="true" />
                <em>{busy ? 'Saving...' : on ? 'On' : 'Off'}</em>
              </label>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const EMPTY_ROOM = { name: '', roomCode: '', masterName: '', masterUsername: '', masterEmail: '' }

// Adds a client's game room with its own master supervisor. The temporary password is shown
// once, here, to pass on privately; the master changes it in Account Settings.
function NewRoomForm({ onCreated }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(EMPTY_ROOM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)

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
      setCreated(data)
      setForm(EMPTY_ROOM)
      onCreated(data.room)
      notifyAuditLogUpdated()
    } catch (createError) {
      setError(createError.message)
    } finally {
      setSaving(false)
    }
  }

  if (created) {
    const link = roomLinkFor(created.room.roomCode)
    return (
      <section className="room-new is-done" aria-live="polite">
        <h2>{created.room.name} is ready</h2>
        <p>Every feature is on. Share these with the room&apos;s owner privately. The password is shown only now.</p>
        <dl className="room-new-details">
          <dt>Room link for players</dt><dd><code>{link}</code></dd>
          <dt>Game room ID</dt><dd><code>{created.room.roomCode}</code></dd>
          <dt>Master supervisor login</dt><dd><code>{created.master.username}</code></dd>
          <dt>Temporary password</dt><dd><code>{created.master.temporaryPassword}</code></dd>
        </dl>
        <p className="room-new-note">They sign in at the supervisor login and change the password in Account Settings.</p>
        <button type="button" className="secondary-btn" onClick={() => { setCreated(null); setOpen(false) }}>Done</button>
      </section>
    )
  }

  if (!open) {
    return (
      <button type="button" className="primary-btn room-new-open" onClick={() => setOpen(true)}>Add a game room</button>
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
        <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Creating...' : 'Create game room'}</button>
        <button type="button" className="secondary-btn" onClick={() => { setOpen(false); setError('') }} disabled={saving}>Cancel</button>
      </div>
    </form>
  )
}

function SupervisorFeatures() {
  const [state, setState] = useState({ loading: true, error: '', rooms: [], catalog: [] })
  const [saving, setSaving] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })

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

  if (state.loading) return <p role="status">Loading game rooms...</p>
  if (state.error) return <p className="status-banner error" role="alert">{state.error}</p>

  return (
    <div className="room-features-page">
      <p className="room-features-intro">
        Switch features on or off for each game room. A switched-off feature disappears for that room&apos;s
        players and staff, and nothing is deleted: switching it back on brings everything back as it was.
      </p>
      {status.message && (
        <p className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</p>
      )}
      <NewRoomForm onCreated={(room) => setState((current) => ({ ...current, rooms: [...current.rooms, room] }))} />
      {state.rooms.map((room) => (
        <RoomCard key={room.id} room={room} catalog={state.catalog} saving={saving} onSwitch={onSwitch} />
      ))}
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
