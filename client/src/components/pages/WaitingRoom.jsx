import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import config from '../../config'
import { hideLiveChat, loadLiveChat, openLiveChat, useLiveChat } from '../../liveChat'
import { askForGameRoom } from '../../roomChoice'
import { isChatLocked, isOn, useRoomFeatures } from '../../roomFeatures'
import { countdownFor } from '../../tierWelcome'
import dragon from '../../assets/dragon/request.png'
import play4PerksLogo from '../../assets/play4perks-logo.png'
import AnonymousSupportWidget from '../ui/AnonymousSupportWidget'
import { DiamondCountdown } from '../ui/DiamondCountdown'
import { Icon } from '../ui/Icon'
import { requestJson } from './GameCredit'
import './CustomerGameRooms.css'

const CHECK_EVERY_MS = 30000

function signOutHere() {
  for (const key of ['p4p_customer_token', 'p4p_customer_phone', 'p4p_user_role']) localStorage.removeItem(key)
  askForGameRoom(false)
}

// The website's LiveChat where the game room uses it, else our own chat with that room's staff.
function MessageTheTeam({ startOpen }) {
  const { features } = useRoomFeatures('customer')
  const [slot, setSlot] = useState(null)
  const known = Object.keys(features).length > 0
  const live = known && isChatLocked(features)
  const { status, unread } = useLiveChat()

  useEffect(() => {
    if (!live) return undefined
    if (startOpen) openLiveChat()
    const timer = window.setTimeout(loadLiveChat, 700)
    return () => { window.clearTimeout(timer); hideLiveChat() }
  }, [live, startOpen])

  if (known && !live && !isOn(features, 'support_chat')) return null
  if (known && !live) {
    return (
      <>
        <div ref={setSlot} className="waiting-slot" />
        <AnonymousSupportWidget role="customer" label="Message the team" slot={slot} startOpen={startOpen} />
      </>
    )
  }
  return (
    <>
      <button type="button" className="game-rooms-submit" onClick={openLiveChat} disabled={!known} aria-busy={status === 'opening'}>
        <Icon name="message" /><span>{status === 'opening' ? 'Opening…' : 'Message the team'}</span>
        {unread > 0 && <em className="waiting-unread" aria-label={`${unread} new messages`}>{unread > 99 ? '99+' : unread}</em>}
      </button>
      {status === 'error' && <p className="game-rooms-error" role="alert">Live Chat couldn&apos;t open. Please try again.</p>}
    </>
  )
}

// "Request a Game Account" is the one feature open to a waiting player. It goes to this room's staff,
// and their answers show here, as there are no notifications yet.
const ANSWERS = { pending: 'Waiting', completed: 'Ready', rejected: 'Not approved' }
function GameAccounts({ checks }) {
  const { features } = useRoomFeatures('customer')
  const on = Object.keys(features).length > 0 && isOn(features, 'game_accounts')
  const [requests, setRequests] = useState([])
  useEffect(() => {
    if (!on) return undefined
    let active = true
    requestJson(config.REST_API.GameAccounts.Me, 'customer').then((data) => { if (active) setRequests(data.requests || []) }).catch(() => {})
    return () => { active = false }
  }, [on, checks])
  if (!on) return null
  return (
    <>
      <Link to="/customer/request-account" className="waiting-account">
        <img src={dragon} alt="" />
        <span><b>Request a Game Account</b><small>Ask the staff to set you up in a game</small></span>
        <Icon name="chevron" />
      </Link>
      {requests.length > 0 && (
        <ul className="waiting-requests" aria-label="Your game account requests">
          {requests.map((request) => (
            <li key={request.id}>
              <span>{request.game}{request.status === 'rejected' && request.message && <small>{request.message}</small>}</span>
              {request.status === 'completed' ? <Link to="/customer/game-logins">See login</Link> : <b className={`is-${request.status}`}>{ANSWERS[request.status]}</b>}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

// All a player sees of a game room until its staff approve them: that they are waiting, a way to
// ask the staff something, and the game account request. The server keeps everything else closed.
export function WaitingRoomPage() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const [checks, setChecks] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetch(config.REST_API.Customer.Session, {
      headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}))
        // Turned down, or the room was closed: this sign-in no longer opens it.
        if (response.status === 401) {
          window.sessionStorage.setItem('p4p_login_notice', data.code === 'ROOM_FROZEN' ? data.message : 'You were signed out of this game room. Please log in again.')
          signOutHere()
          navigate('/login', { replace: true })
          return
        }
        if (!response.ok) throw new Error(data.message || 'Unable to load your request.')
        // Approved: open the room as a new page, so everything loads.
        if (data.status === 'approved') window.location.assign('/customer')
        setSession(data)
        setError('')
      })
      .catch((problem) => { if (!controller.signal.aborted) setError(problem.message) })
    return () => controller.abort()
  }, [navigate, checks])

  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') setChecks((count) => count + 1) }
    const timer = window.setInterval(check, CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', check)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [])

  const room = session?.gameRooms?.find((item) => item.gameRoomId === session.gameRoomId)
  const name = room?.name || 'this game room'
  const countdown = countdownFor({ tier_welcome: session?.tierWelcome })
  return (
    <main className="choose-room-shell">
      <section className="choose-room">
        <img className="choose-room-logo" src={play4PerksLogo} alt="Play4Perks" />
        <div className="waiting-card">
          <span className="waiting-pill"><Icon name="pending" /> Waiting for approval</span>
          <h1>{room?.name || 'Your game room'}</h1>
          <p>The staff of {name} are checking your details. The room opens here as soon as they approve you.</p>
          {error && <p className="game-rooms-error" role="alert">{error}</p>}
          <p className="waiting-ask">Have a question before that?</p>
          <MessageTheTeam startOpen={new URLSearchParams(search).has('chat')} />
        </div>
        <GameAccounts checks={checks} />
        {countdown && <DiamondCountdown planned={countdown} title="Diamond starts in" note="Once you are approved, you will be Diamond too." onStart={() => setChecks((count) => count + 1)} />}
        <Link to="/customer/choose-room" className="choose-room-join"><Icon name="controller" /> Your game rooms</Link>
        <button type="button" className="choose-room-signout" onClick={() => { signOutHere(); navigate('/login', { replace: true }) }}>Sign out</button>
      </section>
    </main>
  )
}
