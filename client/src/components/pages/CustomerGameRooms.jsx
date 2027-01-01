import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { ROOM_STATUS_LABELS, linkedRoomCode, startRoomVisit, switchGameRoom } from '../../gameRooms'
import { cleanRoomCode, roomProblem, typedRoomCode } from '../../roomCode'
import { RoomChoice, useRoomChoice } from '../ui/RoomChoice'
import { askForGameRoom, findRooms, needsRoomSearch, pageOfChosenRoom, roomsToChoose } from '../../roomChoice'
import play4PerksLogo from '../../assets/play4perks-logo.png'
import './CustomerGameRooms.css'
import { PageTitle, TilePicture } from '../ui/PageTitle'
import { GlobalLoader } from '../ui/GlobalLoader'
import { RoomLogo } from '../ui/RoomLogo'
import { RoomSearch } from '../ui/RoomSearch'
import { isChatLocked, isOn } from '../../roomFeatures'
import { MOBILE_ID_HINT, MOBILE_ID_LATER, MOBILE_ID_MAX, cleanMobileId, optionalMobileIdProblem } from '../../playerMobileId'
import { signedOutByHand } from '../../passkey'
import { forgetCustomerData } from '../../customerCache'
import { installForget } from '../../installApp'
import { mayAddRoom } from '../../doubleAccounts'
import { getGorillaReady, gorillaEnters } from '../../gorilla/entrance'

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

// Before a room is deleted: what the player loses, with their own points.
function DeleteRoom({ room, isOnly, onClose, onDeleted }) {
  const [check, setCheck] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const keepRef = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    keepRef.current?.focus()
    fetch(config.REST_API.GameRooms.Leave(room.gameRoomId), { headers: authHeaders(), signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(data.message || 'Unable to check this game room. Please try again.')
        setCheck(data)
      })
      .catch((problem) => { if (!controller.signal.aborted) setError(problem.message) })
    return () => controller.abort()
  }, [room.gameRoomId])
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !deleting) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, deleting])

  const remove = async () => {
    setDeleting(true)
    setError('')
    try {
      const response = await fetch(config.REST_API.GameRooms.Leave(room.gameRoomId), { method: 'POST', headers: authHeaders() })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || 'Unable to delete this game room. Please try again.')
      onDeleted(room, data)
    } catch (problem) {
      setError(problem.message)
      setDeleting(false)
    }
  }

  const points = Number(check?.points || 0)
  return (
    <div className="delete-room-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) onClose() }}>
      <div className="delete-room" role="alertdialog" aria-modal="true" aria-labelledby="delete-room-title" aria-describedby="delete-room-text">
        <h2 id="delete-room-title">Delete {room.name}?</h2>
        {check?.creditWaiting ? (
          <p id="delete-room-text">You have a game credit request waiting there. Cancel it, or wait until staff finish it, and then delete the room.</p>
        ) : (
          <div id="delete-room-text">
            <p className="delete-room-loss">
              {points > 0 ? <>You will lose all your points: <b>{points.toLocaleString('en-US')}</b></> : 'You will lose all your points'}
            </p>
            <p>Your tier and progress in this game room are lost too. This cannot be undone. To come back, you must ask to join again.</p>
            {isOnly && <p>This is your only game room, so you will also be signed out.</p>}
          </div>
        )}
        {error && <p className="game-rooms-error" role="alert">{error}</p>}
        <div className="delete-room-buttons">
          <button type="button" ref={keepRef} onClick={onClose} disabled={deleting}>{check?.creditWaiting ? 'Close' : 'Keep it'}</button>
          {!check?.creditWaiting && <button type="button" className="is-delete" onClick={remove} disabled={deleting || !check}>{deleting ? 'Deleting…' : 'Yes, delete'}</button>}
        </div>
      </div>
    </div>
  )
}

// Tells when the opened room's page can be seen: no "Loading", and on Home its banner's picture (not every room has one).
const NO_BANNER_MS = 1200
function pageWatcher(path) {
  let since = 0
  return () => {
    if (window.location.pathname !== path.split('?')[0] || document.querySelector('.global-loader')) return false
    since ||= Date.now()
    return [...document.querySelectorAll('.cm-banners.is-home img')].some((picture) => picture.complete) || Date.now() - since > NO_BANNER_MS
  }
}

// Shown at every sign-in, and after a tap on the lion: which game room to open. It has no menu, so
// the player picks a room first; the room used last is at the top.
export function ChooseGameRoomPage() {
  const [{ loading, rooms, currentId, error }, setMine] = useMyRooms()
  const opening = useLocation().state?.opening === true
  const [deleting, setDeleting] = useState(null)
  const [deleted, setDeleted] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [switchError, setSwitchError] = useState('')
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const choices = roomsToChoose(rooms, currentId)
  const searchable = needsRoomSearch(choices)
  const shown = searchable ? findRooms(choices, search) : choices

  const withGorilla = choices.some((room) => room.gorilla && room.status === 'approved')
  useEffect(() => (withGorilla ? getGorillaReady() : undefined), [withGorilla])

  const open = async (room, card) => {
    setBusyId(room.gameRoomId)
    setSwitchError('')
    try {
      const path = pageOfChosenRoom(room)
      if (!room.gorilla || room.status !== 'approved') { await switchGameRoom(room.gameRoomId, path); return }
      // The gorilla jumps out of the logo while the room is opened; it is there when the glass breaks.
      const logo = card.querySelector('.room-logo, .stat-picture')?.getBoundingClientRect()
      const entering = gorillaEnters({ from: logo, isReady: pageWatcher(path) })
      try {
        let go = null
        await switchGameRoom(room.gameRoomId, path, (page) => { go = page })
        const { showing } = await entering
        if (!showing) { window.location.assign(go); return }
        startRoomVisit()
        navigate(go, { replace: true })
      } catch (problem) {
        entering.then((answer) => answer.stop())
        throw problem
      }
    } catch (openError) {
      setSwitchError(openError.message)
      setBusyId(null)
    }
  }

  const signOut = () => {
    signedOutByHand()
    for (const key of ['p4p_customer_token', 'p4p_customer_phone', 'p4p_user_role']) localStorage.removeItem(key)
    askForGameRoom(false)
    forgetCustomerData()
    installForget()
    navigate('/login', { replace: true })
  }

  const onDeleted = (room, data) => {
    setDeleting(null)
    if (!data.gameRoomId) {
      window.sessionStorage.setItem('p4p_login_notice', `${room.name} was deleted. You have no game room now. To play again, sign up with a game room ID.`)
      signOut()
      return
    }
    if (data.token) localStorage.setItem('p4p_customer_token', data.token)
    setDeleted(room.name)
    setMine((current) => ({ ...current, rooms: current.rooms.filter((item) => item.gameRoomId !== room.gameRoomId), currentId: data.gameRoomId }))
  }

  // The app was only just opened: one loading sign, and then the whole list at once.
  if (opening && loading) return <GlobalLoader message="Loading..." />
  return (
    <main className="choose-room-shell">
      <section className="choose-room">
        <img className="choose-room-logo" src={play4PerksLogo} alt="Play4Perks" />
        <h1>Choose your game room</h1>
        <p className="choose-room-intro">Tap the room you want to open.</p>
        {loading && <p className="choose-room-intro" role="status">Loading your game rooms…</p>}
        {(error || switchError) && <p className="game-rooms-error" role="alert">{error || switchError}</p>}
        {error && <button type="button" className="choose-room-join" onClick={() => window.location.reload()}>Try again</button>}
        {deleted && <p className="choose-room-deleted" role="status">{deleted} was deleted.</p>}
        {searchable && <RoomSearch value={search} onChange={setSearch} />}
        {choices.length > 0 && shown.length === 0 && <p className="room-search-none" role="status">No game room found.</p>}
        {shown.map((room) => {
          const isLast = room.gameRoomId === currentId
          const note = busyId === room.gameRoomId
            ? 'Opening…'
            : ROOM_STATUS_LABELS[room.status] || (isLast && choices.length > 1 ? 'Last opened' : '')
          return (
            // On touch screens Delete waits behind a swipe to the left; with a mouse it is always there.
            <div className="choose-room-row" key={room.gameRoomId}>
              <button
                type="button"
                className={`choose-room-card${isLast ? ' is-last' : ''}`}
                onClick={(event) => open(room, event.currentTarget)}
                disabled={busyId !== null}
              >
                <RoomLogo gameRoomId={room.gameRoomId} version={room.logo}><TilePicture name="games" className="is-row" /></RoomLogo>
                <span className="choose-room-text">
                  <span className="choose-room-name">{room.name}</span>
                  <span className="choose-room-id">Game room ID: {room.roomCode}</span>
                  {note && <span className="choose-room-note">{note}</span>}
                </span>
                <Icon name="chevron" />
              </button>
              <button type="button" className="choose-room-delete" aria-label={`Delete ${room.name}`} onClick={() => setDeleting(room)} disabled={busyId !== null}>
                <Icon name="trash" /><span>Delete</span>
              </button>
            </div>
          )
        })}
        {shown.length > 0 && <p className="choose-room-hint">Swipe a room to the left to delete it.</p>}
        {!loading && !error && mayAddRoom(rooms) && <Link to="/customer/join-room" className="choose-room-join"><Icon name="plus" /> Add Gameroom</Link>}
        <button type="button" className="choose-room-signout" onClick={signOut}>Sign out</button>
      </section>
      {deleting && <DeleteRoom room={deleting} isOnly={choices.length === 1} onClose={() => setDeleting(null)} onDeleted={onDeleted} />}
    </main>
  )
}

// The only place a player types a game room ID after sign-up: once per room they join.
// That room's staff approve the request, as for a new sign-up.
export function JoinGameRoomPage() {
  const [{ loading, rooms }, setRooms] = useMyRooms()
  const [form, setForm] = useState(() => ({ roomCode: linkedRoomCode(), playerMobileId: '' }))
  const roomChoice = useRoomChoice(form.roomCode)
  const [fieldErrors, setFieldErrors] = useState({})
  const [status, setStatus] = useState({ type: 'idle', message: '' })
  const [saving, setSaving] = useState(false)
  const [joined, setJoined] = useState(null)
  const [canAsk, setCanAsk] = useState(false)
  const [opening, setOpening] = useState(false)

  // The new room's staff can be asked something straight away, unless that room has no chat.
  const askTheTeam = async () => {
    setOpening(true)
    setStatus({ type: 'idle', message: '' })
    try {
      await switchGameRoom(joined.gameRoomId, '/customer/waiting?chat=1')
    } catch (openError) {
      setStatus({ type: 'error', message: openError.message })
      setOpening(false)
    }
  }

  const change = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: name === 'roomCode' ? typedRoomCode(value) : value }))
    setFieldErrors((current) => ({ ...current, [name]: '' }))
  }

  const submit = async (event) => {
    event.preventDefault()
    const errors = {}
    const notChosen = roomProblem(form.roomCode, roomChoice)
    if (notChosen) errors.roomCode = notChosen
    if (roomChoice.failed) roomChoice.retry()
    const mobileIdError = optionalMobileIdProblem(form.playerMobileId)
    if (mobileIdError) errors.playerMobileId = mobileIdError
    setFieldErrors(errors)
    if (errors.roomCode) event.currentTarget.elements.roomCode.scrollIntoView({ block: 'center' })
    if (Object.keys(errors).length) return
    setSaving(true)
    setStatus({ type: 'idle', message: '' })
    try {
      const response = await fetch(config.REST_API.GameRooms.Join, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode: cleanRoomCode(form.roomCode), playerMobileId: cleanMobileId(form.playerMobileId) }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || 'Unable to join this game room.')
      setJoined(data.gameRoom)
      fetch(`${config.REST_API.Features.Mine}?room=${encodeURIComponent(cleanRoomCode(form.roomCode))}`)
        .then((answer) => (answer.ok ? answer.json() : null))
        .then((answer) => setCanAsk(Boolean(answer) && (isOn(answer.features, 'support_chat') || isChatLocked(answer.features))))
        .catch(() => {})
      setRooms((current) => ({ ...current, rooms: data.gameRooms || current.rooms }))
    } catch (joinError) {
      setStatus({ type: 'error', message: joinError.message })
    } finally {
      setSaving(false)
    }
  }

  // An unknown or unchecked ID says so at once; the rest only after trying to go on.
  const roomError = !roomChoice.chosen && (roomChoice.notFound || roomChoice.failed ? roomProblem(form.roomCode, roomChoice) : fieldErrors.roomCode)

  return (
    <AppLayout route="customer">
      <section className="game-rooms-page">
        <PageTitle picture="games" title="Add Gameroom" />
        {joined ? (
          <div className="game-rooms-done" role="status">
            <Icon name="check" />
            <h2>Request sent to {joined.name}</h2>
            <p>The staff of {joined.name} will check your details. You will get a notification when you are approved, and the room will appear in your game room list at the top of the screen.</p>
            {status.message && <p className="game-rooms-error" role="alert">{status.message}</p>}
            {canAsk && <button type="button" className="game-rooms-submit" onClick={askTheTeam} disabled={opening}><Icon name="message" /><span>{opening ? 'Opening…' : 'Message the team'}</span></button>}
            <Link to="/customer" className={`game-rooms-submit${canAsk ? ' is-second' : ''}`}><span>Back to home</span><Icon name="arrowRight" /></Link>
          </div>
) : loading ? null : !mayAddRoom(rooms) ? (
          <div className="game-rooms-done is-one" role="status">
            <Icon name="info" />
            <h2>One phone number, one game room</h2>
            <p>You already have a game room, so you can’t add another one. If you want to change your game room, please write to your team in the chat.</p>
            <Link to="/customer" className="game-rooms-submit"><span>Back to home</span><Icon name="arrowRight" /></Link>
          </div>
        ) : (
          <form className="game-rooms-form" onSubmit={submit} noValidate>
            <div className="game-rooms-form-head">
              <div>
                <p className="game-rooms-eyebrow">Same login</p>
                <p className="game-rooms-intro">Enter the game room ID the room gave you. One phone number can be in one game room.</p>
              </div>
            </div>
            {status.message && <p className="game-rooms-error" role="alert">{status.message}</p>}
            <label className="game-rooms-field">
              <span className="game-rooms-label">Game Room ID</span>
              <span className={`game-rooms-input${roomError ? ' has-error' : ''}${roomChoice.chosen ? ' is-found' : ''}`}>
                <Icon name="controller" />
                <input name="roomCode" inputMode="numeric" autoComplete="off" value={form.roomCode} onChange={change} placeholder="7 digits" aria-required="true" />
              </span>
              {roomError && <span className="field-error-msg">{roomError}</span>}
            </label>
            <RoomChoice choice={roomChoice} missing={Boolean(fieldErrors.roomCode)} />
            <label className="game-rooms-field">
              <span className="game-rooms-label">Player Mobile ID in this room (optional)</span>
              <span className={`game-rooms-input${fieldErrors.playerMobileId ? ' has-error' : ''}`}>
                <Icon name="phone" />
                <input name="playerMobileId" autoComplete="off" value={form.playerMobileId} onChange={change} maxLength={MOBILE_ID_MAX} autoCapitalize="none" autoCorrect="off" spellCheck="false" placeholder={MOBILE_ID_HINT} />
              </span>
              {fieldErrors.playerMobileId ? <span className="field-error-msg">{fieldErrors.playerMobileId}</span> : <small className="game-rooms-later">{MOBILE_ID_LATER}</small>}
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
                  <RoomLogo gameRoomId={mine.gameRoomId} version={mine.logo} className="is-small">
                    <span className="game-rooms-mine-icon" aria-hidden="true">{String(mine.name || '?').trim().charAt(0).toUpperCase()}</span>
                  </RoomLogo>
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
