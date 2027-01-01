import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import config from '../../config'
import { SLICE, pointsText, prizeList, sliceLabel, stopAngle, topPrize } from '../../dailySpin'
import { isOn, useRoomFeatures } from '../../roomFeatures'
// Small and part of the code, so the lion is there together with the wheel.
import lionPicture from '../../assets/spin-lion.png?inline'
import { spinSlot } from '../../spinSlot'
import { useRemembered } from '../../useRemembered'
import { Icon } from './Icon'
import { TilePicture } from './PageTitle'
import { MissionsPopup, loadTodaysMissions } from './MissionsPopup'
import { Popup } from './Popup'
import { LeaderboardPopup, loadBoard } from './Leaderboard'
import { SpinStrip } from './SpinStrip'
import { SpinWinPopup } from './SpinWin'
import './DailySpin.css'
import { useRefreshes } from '../../live'
import { openSound, restSound } from '../../gorilla/sound'
import { setupGate, verifyGate } from '../../setupRules'

const API = config.REST_API.DailySpin
const SPIN_MS = 5000 // as long as the turn in DailySpin.css
const BULBS = Array.from({ length: 24 }, (_, i) => i * 15)
const SHOW_SLICE_MS = 1300 // the winning slice flashes, then the celebration takes over
const WAIT_MS = 4000 // for missions that are slow to come

async function request(url, options = {}) {
  const response = await fetch(url, { cache: 'no-store', ...options, headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Something went wrong. Please try again.'), { code: data?.code })
  return data
}

const corner = (degrees) => {
  const angle = (degrees * Math.PI) / 180
  return `${(87 * Math.sin(angle)).toFixed(2)} ${(-87 * Math.cos(angle)).toFixed(2)}`
}
const WEDGE = `M0 0L${corner(-SLICE / 2)}A87 87 0 0 1 ${corner(SLICE / 2)}Z`
// Deep and bright purple in turns, with a pink one between; the biggest prize is gold.
const COLORS = ['violet', 'night', 'pink', 'night']
const GRADIENTS = { violet: ['#3a0d80', '#a946ff'], night: ['#160433', '#4a1a96'], pink: ['#5a0a78', '#ee3fd6'], gold: ['#d97a06', '#ffe27a'] }

// Only the slices turn; the gold rim with its lights, the pointer and the lion stand still.
function Wheel({ prizes, angle, spinning, won }) {
  const best = topPrize(prizes)
  return (
    <div className={`spin-wheel${spinning ? ' is-spinning' : ''}${won !== null ? ' is-over' : ''}`} aria-hidden="true">
      <i className="spin-rays" />
      <svg viewBox="-100 -100 200 200" className="spin-rotor" style={{ transform: `rotate(${angle}deg)` }} focusable="false">
        <defs>
          {Object.entries(GRADIENTS).map(([name, [inside, outside]]) => (
            <radialGradient key={name} id={`spin-${name}`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="90"><stop offset=".25" stopColor={inside} /><stop offset="1" stopColor={outside} /></radialGradient>
          ))}
        </defs>
        {prizes.map((prize, index) => (
          <g key={index} transform={`rotate(${index * SLICE})`} className={`spin-slice${prize.points === best ? ' is-best' : ''}${won === index ? ' is-won' : ''}`}>
            <path d={WEDGE} fill={`url(#spin-${prize.points === best ? 'gold' : COLORS[index % COLORS.length]})`} />
            <text y="-58" textAnchor="middle">{sliceLabel(prize.points)}</text>
          </g>
        ))}
      </svg>
      <svg viewBox="-100 -100 200 200" className="spin-frame" focusable="false">
        <defs>
          <linearGradient id="spin-rim" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff2b0" /><stop offset=".3" stopColor="#f5b52a" /><stop offset=".55" stopColor="#a8620a" /><stop offset=".8" stopColor="#ffd95a" /><stop offset="1" stopColor="#c97d12" /></linearGradient>
        </defs>
        <circle r="93" fill="none" stroke="url(#spin-rim)" strokeWidth="13" />
        <circle r="93" fill="none" stroke="#2a0c55" strokeWidth="7" />
        {BULBS.map((degrees) => <circle key={degrees} r="2.3" cy="-93" transform={`rotate(${degrees})`} className="spin-bulb" />)}
        <circle r="26" fill="#1a0533" stroke="url(#spin-rim)" strokeWidth="5" />
      </svg>
      <span className="spin-lion"><img src={lionPicture} alt="" /></span>
      <svg viewBox="0 0 40 48" className="spin-pointer" focusable="false">
        <path d="M20 46 5 18a16.5 16.5 0 1 1 30 0z" fill="url(#spin-rim)" stroke="#4a1a04" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="20" cy="15" r="7" fill="#c02bff" stroke="#fff2b0" strokeWidth="1.5" /><circle cx="17.5" cy="12.5" r="2" fill="#ffd9ff" />
      </svg>
    </div>
  )
}

function SpinPopup({ spin, sound, onResult, onClose }) {
  const [phase, setPhase] = useState(spin.mine ? 'done' : spin.soldOut ? 'soldOut' : 'ready')
  const [prizes, setPrizes] = useState(spin.prizes)
  const [result, setResult] = useState(null)
  const [angle, setAngle] = useState(0)
  const [error, setError] = useState('')
  const timer = useRef(null)
  const text = useRef(null)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => { open.current = false; clearTimeout(timer.current) }
  }, [])

  const close = () => text.current?.closest('dialog').querySelector('.popup-close').click()
  // The wheel closes by itself for the celebration.
  useEffect(() => {
    if (phase !== 'won') return undefined
    const wait = setTimeout(close, SHOW_SLICE_MS)
    return () => clearTimeout(wait)
  }, [phase])

  const turn = async () => {
    if (phase !== 'ready') return
    setPhase('spinning')
    // The leaderboard after it has sound, and a phone opens that only during a touch.
    if (sound) openSound()
    setError('')
    try {
      const drawn = await request(API.Spin, { method: 'POST' })
      // Saved on the server from here on, also when the pop-up is closed while it turns.
      if (!open.current) { onResult(drawn.points); return }
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      setPrizes(drawn.prizes)
      setResult(drawn)
      setAngle(stopAngle(drawn.slice, Math.random() * 2 - 1))
      timer.current = setTimeout(() => { setPhase('won'); onResult(drawn.points) }, still ? 0 : SPIN_MS + 250)
    } catch (problem) {
      // Also when spun on another phone, or switched off since: then there is nothing to try again.
      setPhase(problem.code === 'SOLD_OUT' ? 'soldOut' : ['ALREADY_SPUN', 'SPIN_OFF', 'FEATURE_OFF'].includes(problem.code) ? 'stopped' : 'ready')
      if (problem.code !== 'SOLD_OUT') setError(problem.message)
    }
  }

  const points = result?.points ?? spin.mine?.points
  const worth = points ? points / spin.pointsPerDollar : 0
  return (
    <Popup className="spin-popup" labelledBy="spin-title" describedBy="spin-text" onClose={onClose}>
      <h2 id="spin-title"><span>Daily Spin</span></h2>
      <Wheel prizes={prizes} angle={angle} spinning={phase === 'spinning'} won={phase === 'won' ? result.slice : null} />
      <div ref={text} id="spin-text" className="spin-text" aria-live="polite">
        {phase === 'ready' && <p>One free spin a day<b className="spin-upto">Win up to {pointsText(topPrize(prizes))}</b></p>}
        {phase === 'spinning' && <p>Good luck…</p>}
        {phase === 'won' && <p className="spin-won is-new"><small>You won</small><strong>{pointsText(points)}</strong>{worth >= 0.01 && `Worth $${worth.toFixed(2)}. `}Next spin tomorrow.</p>}
        {phase === 'done' && <p className="spin-won"><small>You won today</small><strong>{pointsText(points)}</strong>Next spin tomorrow.</p>}
        {phase === 'soldOut' && <p>Today&apos;s points are all gone. Come back tomorrow!</p>}
        {error && <p className="spin-error" role="alert">{error}</p>}
      </div>
      {['ready', 'spinning'].includes(phase)
        ? <button type="button" className="spin-button" disabled={phase !== 'ready'} onClick={turn}>{phase === 'ready' ? 'Spin' : 'Spinning…'}</button>
        : <button type="button" className="spin-button" onClick={close}>{phase === 'won' ? 'Great!' : 'Close'}</button>}
      <details className="spin-chances">
        <summary>Prizes and chances</summary>
        <ul>{prizeList(prizes).map((prize) => <li key={prize.points}><b>{pointsText(prize.points)}</b> {prize.chance}%</li>)}</ul>
        <p>There is a total of points to win each day. A prize that is bigger than what is left that day is out of the draw. A new day starts at midnight US Eastern.</p>
      </details>
    </Popup>
  )
}

function SpinCard({ spin, onOpen }) {
  const ready = !spin.mine && !spin.soldOut
  const text = spin.mine ? `You won ${pointsText(spin.mine.points)} today. Next spin tomorrow.` : spin.soldOut ? "Today's points are all gone. Come back tomorrow!" : `One free spin a day. Win up to ${pointsText(topPrize(spin.prizes))}.`
  return (
    <div className="promo-home spin-home">
      <button type="button" className={`promo-card spin-card${ready ? ' is-ready' : ''}`} aria-haspopup="dialog" onClick={onOpen}>
        <TilePicture name="spin" className="promo-picture" />
        <span className="promo-copy"><strong>Daily Spin</strong><span>{text}</span></span>
        {ready ? <b className="spin-go">Spin now</b> : <Icon name="chevron" className="promo-go" />}
      </button>
    </div>
  )
}

// Which sign-in and day the wheel was already shown for. Kept only while the page is loaded, so it
// opens again after a refresh or a new sign-in, but not each time the player comes back to Home.
let shownFor = ''
// The day the prize was already celebrated for.
let celebratedFor = ''
const visit = (day) => `${window.localStorage.getItem('p4p_customer_token')}:${day}`

// On the player's home page while the Daily Spin is on. The wheel opens by itself when the player
// signs in or opens the app, until that day's spin is taken; the line in the mini games banner, or the card where a game room
// has no such banner, opens it again.
export function DailySpinHome({ onWon }) {
  const { features } = useRoomFeatures('customer')
  const on = features.daily_spin === true
  const [spin, setSpin] = useRemembered('dailySpin')
  const [open, setOpen] = useState(false)
  const missionsOn = isOn(features, 'daily_missions')
  // After the spin, once the wheel is closed: first the prize, then the leaderboard, then today's missions.
  const [prize, setPrize] = useState(null)
  const boardOn = features.leaderboard === true
  const [boardNext, setBoardNext] = useState(false)
  const [board, setBoard] = useState(null)
  const [missionsNext, setMissionsNext] = useState(false)
  const [missions, setMissions] = useState([])
  const here = useRef(false)
  const slot = useSyncExternalStore(spinSlot.subscribe, spinSlot.get)
  // "Get the best experience" and "Please verify your birthday again" go first; the wheel opens when they are closed.
  const setupClear = useSyncExternalStore(setupGate.subscribe, setupGate.isClear)
  const verifyClear = useSyncExternalStore(verifyGate.subscribe, verifyGate.isClear)
  const wheel = open && setupClear && verifyClear
  const load = useCallback(() => request(API.Me).then((data) => {
    // An answer from just before the spin was saved must not hide what was won.
    setSpin((current) => (current?.mine && data.spin && !data.spin.mine && data.spin.day === current.day ? current : data.spin))
    return data.spin
  }).catch(() => null), [setSpin])

  // The first look, and again on every new day while the app stays open.
  const offer = useCallback(() => load().then((loaded) => {
    if (here.current && loaded && !loaded.mine && !loaded.soldOut && shownFor !== visit(loaded.day)) setOpen(true)
  }), [load])
  useEffect(() => {
    here.current = true
    if (on) offer()
    return () => { here.current = false }
  }, [on, offer])
  // Staff may have changed the prizes; an open wheel stays as it is.
  const refreshes = useRefreshes()
  const wheelOpen = useRef(false)
  wheelOpen.current = open
  useEffect(() => { if (on && refreshes && !wheelOpen.current) load() }, [on, refreshes, load])
  // Remembered once it is really on the screen, not when the player left the page before that.
  useEffect(() => { if (wheel && spin) shownFor = visit(spin.day) }, [wheel, spin])
  useEffect(() => {
    if (!spin) return undefined
    const check = () => { if (!document.hidden && Date.now() >= Date.parse(spin.nextAt)) offer() }
    const timer = setInterval(check, 30000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [spin, offer])

  const celebrate = (points) => {
    if (celebratedFor === visit(spin.day)) return
    celebratedFor = visit(spin.day)
    setPrize(points)
    // Both are read during the celebration, so they are there when it closes.
    if (boardOn) {
      setBoardNext(true)
      loadBoard('week').then((loaded) => { if (loaded?.players.length) setBoard(loaded); else { setBoardNext(false); restSound() } })
    }
    if (!missionsOn) return
    setMissionsNext(true)
    loadTodaysMissions().then((loaded) => { if (loaded.length) setMissions(loaded); else setMissionsNext(false) })
  }
  // Too slow: the player is already using the home page.
  const afterPrize = !open && prize === null
  const waiting = afterPrize && ((boardNext && !board) || (missionsNext && !missions.length))
  useEffect(() => {
    if (!waiting) return undefined
    const timer = setTimeout(() => {
      if (boardNext && !board) { setBoardNext(false); restSound() }
      if (missionsNext && !missions.length) setMissionsNext(false)
    }, WAIT_MS)
    return () => clearTimeout(timer)
  }, [waiting, boardNext, board, missionsNext, missions])
  const won = (points) => { setSpin((current) => ({ ...current, mine: { points } })); celebrate(points); onWon?.() }
  // Read again, in case it was closed while the wheel was turning.
  const close = () => {
    setOpen(false)
    load().then((loaded) => { if (loaded?.mine && !spin.mine) { celebrate(loaded.mine.points); onWon?.() } })
  }

  if (!on || !spin) return null
  const show = () => setOpen(true)
  return (
    <>
      {slot ? createPortal(<SpinStrip spin={spin} onOpen={show} />, slot) : <SpinCard spin={spin} onOpen={show} />}
      {wheel && <SpinPopup key={spin.day} spin={spin} sound={boardOn} onResult={won} onClose={close} />}
      {prize !== null && !open && <SpinWinPopup points={prize} pointsPerDollar={spin.pointsPerDollar} onClose={() => setPrize(null)} />}
      {boardNext && afterPrize && board && <LeaderboardPopup first={board} onClose={() => setBoardNext(false)} />}
      {missionsNext && !boardNext && afterPrize && missions.length > 0 && <MissionsPopup missions={missions} onClose={() => setMissionsNext(false)} />}
    </>
  )
}
