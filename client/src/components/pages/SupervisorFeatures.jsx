import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { forgetRoomFeatures } from '../../roomFeatures'
import './SupervisorFeatures.css'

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
      {state.rooms.map((room) => (
        <RoomCard key={room.id} room={room} catalog={state.catalog} saving={saving} onSwitch={onSwitch} />
      ))}
    </div>
  )
}

export function SupervisorFeaturesPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><h1>Game Room Features</h1></div>
      <SupervisorFeatures />
    </AppLayout>
  )
}
