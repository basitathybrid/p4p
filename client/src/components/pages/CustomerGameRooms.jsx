import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { ROOM_STATUS_LABELS, cleanRoomCode, linkedRoomCode, lookUpGameRoom, switchGameRoom } from '../../gameRooms'
import './CustomerGameRooms.css'

const PLAYER_MOBILE_ID_PATTERN = /^[Mm]-\d{3}-\d{3}-\d{3}$/

function authHeaders() {
  return { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` }
}

function useMyRooms() {
  const [state, setState] = useState({ loading: true, rooms: [], currentId: null, error: '' })
  useEffect(() => {
    const controller = new AbortController()
    fetch(config.REST_API.GameRooms.Mine, { headers: authHeaders(), signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(data.message || 'Unable to load your game rooms.')
        setState({ loading: false, rooms: data.gameRooms || [], currentId: data.gameRoomId, error: '' })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ loading: false, rooms: [], currentId: null, error: error.message })
      })
    return () => controller.abort()
  }, [])
  return [state, setState]
}

// Shown once, at the first sign-in after a player joins another room: which room to open.
export function ChooseGameRoomPage() {
  const [{ loading, rooms, error }] = useMyRooms()
  const [busyId, setBusyId] = useState(null)
  const [switchError, setSwitchError] = useState('')

  const open = async (room) => {
    setBusyId(room.gameRoomId)
    setSwitchError('')
    try {
      await switchGameRoom(room.gameRoomId)
    } catch (openError) {
      setSwitchError(openError.message)
      setBusyId(null)
    }
  }

  return (
    <AppLayout route="customer">
      <section className="game-rooms-page">
        <div className="page-header compact"><h1>Choose your game room</h1></div>
        <p className="game-rooms-intro">You belong to more than one game room. Pick the one to open now. You can switch any time from the room name at the top of the screen.</p>
        {loading && <p className="game-rooms-note">Loading your game rooms…</p>}
        {(error || switchError) && <p className="game-rooms-error" role="alert">{error || switchError}</p>}
        <div className="game-rooms-list">
          {rooms.filter((room) => room.status !== 'rejected').map((room) => (
            <button type="button" key={room.gameRoomId} className="game-rooms-card" onClick={() => open(room)} disabled={busyId !== null}>
              <span className="game-rooms-card-name">{room.name}</span>
              <span className="game-rooms-card-note">{busyId === room.gameRoomId ? 'Opening…' : ROOM_STATUS_LABELS[room.status] || 'Tap to open'}</span>
              <Icon name="chevron" />
            </button>
          ))}
        </div>
      </section>
    </AppLayout>
  )
}

// The only place a player types a game room ID after sign-up: once per room they join.
// That room's staff approve the request, as for a new sign-up.
export function JoinGameRoomPage() {
  const [{ rooms }, setRooms] = useMyRooms()
  const [form, setForm] = useState(() => ({ roomCode: linkedRoomCode(), playerMobileId: '' }))
  const [room, setRoom] = useState(null)
  const [roomError, setRoomError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [status, setStatus] = useState({ type: 'idle', message: '' })
  const [saving, setSaving] = useState(false)
  const [joined, setJoined] = useState(null)

  // Shows the room's name as soon as a full game room ID is typed or comes from a link.
  useEffect(() => {
    const code = cleanRoomCode(form.roomCode)
    setRoom(null)
    setRoomError('')
    if (!code) return undefined
    let active = true
    const timer = setTimeout(() => {
      lookUpGameRoom(code)
        .then((found) => {
          if (!active) return
          setRoom(found)
          setRoomError(found ? '' : 'We could not find that game room ID.')
        })
        .catch(() => { if (active) setRoomError('Unable to check this game room ID right now.') })
    }, 350)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [form.roomCode])

  const change = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: name === 'roomCode' ? value.replace(/\D/g, '').slice(0, 32) : value }))
    setFieldErrors((current) => ({ ...current, [name]: '' }))
  }

  const submit = async (event) => {
    event.preventDefault()
    const errors = {}
    if (!cleanRoomCode(form.roomCode)) errors.roomCode = 'Enter the game room ID your game room gave you.'
    if (!PLAYER_MOBILE_ID_PATTERN.test(form.playerMobileId.trim())) errors.playerMobileId = 'Enter your player mobile ID for this room, e.g. M-665-778-889.'
    setFieldErrors(errors)
    if (Object.keys(errors).length) return
    setSaving(true)
    setStatus({ type: 'idle', message: '' })
    try {
      const response = await fetch(config.REST_API.GameRooms.Join, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode: cleanRoomCode(form.roomCode), playerMobileId: form.playerMobileId.trim() }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || 'Unable to join this game room.')
      setJoined(data.gameRoom)
      setRooms((current) => ({ ...current, rooms: data.gameRooms || current.rooms }))
    } catch (joinError) {
      setStatus({ type: 'error', message: joinError.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppLayout route="customer">
      <section className="game-rooms-page">
        <div className="page-header compact"><h1>Join another game room</h1></div>
        {joined ? (
          <div className="game-rooms-done" role="status">
            <Icon name="check" />
            <h2>Request sent to {joined.name}</h2>
            <p>The staff of {joined.name} will check your details. You will get a notification when you are approved, and the room will appear in your game room list at the top of the screen.</p>
            <Link to="/customer" className="game-rooms-submit"><span>Back to home</span><Icon name="arrowRight" /></Link>
          </div>
        ) : (
          <form className="game-rooms-form" onSubmit={submit} noValidate>
            <div className="game-rooms-form-head">
              <span className="game-rooms-form-icon" aria-hidden="true"><Icon name="gamepad" /></span>
              <div>
                <p className="game-rooms-eyebrow">One login, more rooms</p>
                <p className="game-rooms-intro">Enter the game room ID the new room gave you, and your player mobile ID there. You keep the same login.</p>
              </div>
            </div>
            {status.message && <p className="game-rooms-error" role="alert">{status.message}</p>}
            <label className="game-rooms-field">
              <span className="game-rooms-label">Game Room ID</span>
              <span className={`game-rooms-input${fieldErrors.roomCode || roomError ? ' has-error' : ''}${room ? ' is-found' : ''}`}>
                <Icon name="controller" />
                <input name="roomCode" inputMode="numeric" autoComplete="off" value={form.roomCode} onChange={change} placeholder="e.g. 6326749" />
              </span>
              {room && <span className="game-rooms-found"><Icon name="check" /> You are joining {room.name}</span>}
              {(fieldErrors.roomCode || roomError) && <span className="field-error-msg">{fieldErrors.roomCode || roomError}</span>}
            </label>
            <label className="game-rooms-field">
              <span className="game-rooms-label">Player Mobile ID in this room</span>
              <span className={`game-rooms-input${fieldErrors.playerMobileId ? ' has-error' : ''}`}>
                <Icon name="phone" />
                <input name="playerMobileId" autoComplete="off" value={form.playerMobileId} onChange={change} placeholder="e.g. M-665-778-889" />
              </span>
              {fieldErrors.playerMobileId && <span className="field-error-msg">{fieldErrors.playerMobileId}</span>}
            </label>
            <button type="submit" className="game-rooms-submit" disabled={saving}>
              <span>{saving ? 'Sending…' : 'Ask to join'}</span>{!saving && <Icon name="arrowRight" />}
            </button>
            <p className="game-rooms-hint">The room&apos;s staff check your details first. You&apos;ll get a notification when you&apos;re in.</p>
          </form>
        )}
        {rooms.length > 0 && (
          <div className="game-rooms-mine">
            <h2>Your game rooms <span>{rooms.length}</span></h2>
            <ul>
              {rooms.map((mine) => (
                <li key={mine.gameRoomId}>
                  <span className="game-rooms-mine-icon" aria-hidden="true">{String(mine.name || '?').trim().charAt(0).toUpperCase()}</span>
                  <span className="game-rooms-mine-name">{mine.name}</span>
                  <span className={`game-rooms-status is-${mine.status || 'approved'}`}>{ROOM_STATUS_LABELS[mine.status] || 'Member'}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </AppLayout>
  )
}
