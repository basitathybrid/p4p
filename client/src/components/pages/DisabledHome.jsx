import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import config from '../../config'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { signedOutByHand } from '../../passkey'
import chest from '../../assets/bonus-chest.svg'
import chains from '../../assets/chains-tile.svg'
import hanging from '../../assets/chain-hang.svg'
import play4PerksLogo from '../../assets/play4perks-logo.png'
import games from '../../assets/gold/games.png'
import cashback from '../../assets/gold/cashback.png'
import missions from '../../assets/gold/missions.png'
import tiers from '../../assets/gold/tiers.png'
import promos from '../../assets/gold/promos.png'
import birthday from '../../assets/gold/birthday.png'
import refer from '../../assets/gold/refer.png'
import community from '../../assets/gold/community.png'
import lounge from '../../assets/gold/dragon.png'
import profile from '../../assets/gold/profile.png'
import { Icon } from '../ui/Icon'
import { MessageTheTeam, signOutHere } from './WaitingRoom'
import './CustomerGameRooms.css'
import './DisabledHome.css'

const CHECK_EVERY_MS = 30000
const CHAINED = [
  ['Games', games, 'free_games'], ['Cashback', cashback, 'cashback'], ['Missions', missions, 'daily_missions'], ['Tiers', tiers],
  ['Promos', promos, 'promos'], ['Birthday', birthday, 'birthday_freeplay'], ['Refer', refer, 'referrals'], ['Community', community, 'community_feed'], ['Lounge', lounge, 'game_lounge'], ['Perk Pass', profile],
]
const dayText = (at) => new Date(at).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' })

// Home of a player whose account is disabled after 30 days without a load (Damian, 2026-12-31): a sign that says
// sorry, the messenger and claiming points, and everything else in chains. The server refuses the rest (server/disableRule.js).
// It looks again every half minute, so a load opens the room by itself.
export function DisabledHome() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const { features } = useRoomFeatures('customer')
  const [session, setSession] = useState(null)
  const [checks, setChecks] = useState(0)
  const [pulled, setPulled] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetch(config.REST_API.Customer.Session, { headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` }, cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}))
        if (response.status === 401) {
          window.sessionStorage.setItem('p4p_login_notice', ['ROOM_FROZEN', 'PHONE_BANNED'].includes(data.code) ? data.message : 'You were signed out of this game room. Please log in again.')
          signOutHere()
          navigate('/login', { replace: true })
          return
        }
        if (!response.ok) return
        // Open again: as a new page, so everything loads.
        if (!data.disabled) window.location.assign('/customer')
        setSession(data)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [navigate, checks])

  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') setChecks((count) => count + 1) }
    const timer = window.setInterval(check, CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', check)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [])

  const mayClaim = isOn(features, 'game_credit')
  const room = session?.gameRooms?.find((item) => item.gameRoomId === session.gameRoomId)?.name || 'your game room'
  return (
    <main className="choose-room-shell disabled-shell">
      <div className="disabled-page">
        <img className="disabled-logo" src={play4PerksLogo} alt="Play4Perks" />
        <section className="disabled-sign" aria-labelledby="disabled-title">
          <img className="disabled-hang is-left" src={hanging} alt="" /><img className="disabled-hang is-right" src={hanging} alt="" />
          <img className="disabled-chest" src={chest} alt="" width="596" height="536" />
          <div className="disabled-copy">
            <h1 id="disabled-title"><span>I&apos;m sorry</span> Your account is disabled</h1>
            <p>{session?.lastLoadAt ? `You have not loaded at ${room} since ${dayText(session.lastLoadAt)}.` : `You have not loaded at ${room} in 30 days.`}</p>
            <p className="disabled-how"><b>Load to open it again.</b> It opens by itself a few minutes later.</p>
            <p>{mayClaim ? 'Until then you can message the team and claim your points.' : 'Until then you can message the team. Your points are safe.'}</p>
            <div className="disabled-message">
              <MessageTheTeam startOpen={new URLSearchParams(search).has('chat')} />
              {mayClaim && <Link to="/customer/game-credit" className="game-rooms-submit is-second"><Icon name="coins" /><span>Claim points</span></Link>}
            </div>
          </div>
        </section>
        <ul className="disabled-tiles" aria-label="Closed until you load">
          {CHAINED.filter(([, , feature]) => isOn(features, feature)).map(([name, picture]) => (
            <li key={name}>
              <button type="button" className={pulled === name ? 'is-pulled' : ''} aria-label={`${name}: closed until you load`} onClick={() => setPulled(name)} onAnimationEnd={() => setPulled('')}>
                <img className="disabled-picture" src={picture} alt="" />
                <span>{name}</span>
                <img className="disabled-chains" src={chains} alt="" />
              </button>
            </li>
          ))}
        </ul>
        <div className="disabled-foot">
          <Link to="/customer/choose-room" className="choose-room-join"><Icon name="controller" /> Your game rooms</Link>
          <button type="button" className="choose-room-signout" onClick={() => { signedOutByHand(); signOutHere(); navigate('/login', { replace: true }) }}>Sign out</button>
        </div>
      </div>
    </main>
  )
}
