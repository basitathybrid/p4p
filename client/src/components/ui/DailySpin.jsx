import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { SLICE, pointsText, prizeList, sliceLabel, stopAngle, topPrize } from '../../dailySpin'
import { useRoomFeatures } from '../../roomFeatures'
import { Icon } from './Icon'
import { TilePicture } from './PageTitle'
import { Popup } from './Popup'
import './DailySpin.css'

const API = config.REST_API.DailySpin
const SPIN_MS = 5000 // as long as the turn in DailySpin.css
const CONFETTI = Array.from({ length: 18 }, (_, i) => i)

async function request(url, options = {}) {
  const response = await fetch(url, { cache: 'no-store', ...options, headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Something went wrong. Please try again.'), { code: data?.code })
  return data
}

const corner = (degrees) => {
  const angle = (degrees * Math.PI) / 180
  return `${(92 * Math.sin(angle)).toFixed(2)} ${(-92 * Math.cos(angle)).toFixed(2)}`
}
const WEDGE = `M0 0L${corner(-SLICE / 2)}A92 92 0 0 1 ${corner(SLICE / 2)}Z`

function Wheel({ prizes, angle, spinning, won }) {
  const best = topPrize(prizes)
  return (
    <div className="spin-wheel" aria-hidden="true">
      <svg viewBox="-100 -100 200 200" className={spinning ? 'is-spinning' : undefined} style={{ transform: `rotate(${angle}deg)` }} focusable="false">
        <circle r="98" className="spin-rim" />
        {prizes.map((prize, index) => (
          <g key={index} transform={`rotate(${index * SLICE})`} className={`spin-slice${prize.points === best ? ' is-best' : index % 2 ? ' is-odd' : ''}${won === index ? ' is-won' : ''}`}>
            <path d={WEDGE} />
            <text y="-62" textAnchor="middle">{sliceLabel(prize.points)}</text>
          </g>
        ))}
        {prizes.map((_, index) => <circle key={index} r="2.6" cy="-95" transform={`rotate(${(index + 0.5) * SLICE})`} className="spin-light" />)}
        <circle r="17" className="spin-hub" />
      </svg>
      <i className="spin-pointer" />
    </div>
  )
}

function SpinPopup({ spin, onResult, onClose }) {
  const [phase, setPhase] = useState(spin.mine ? 'done' : spin.soldOut ? 'soldOut' : 'ready')
  const [prizes, setPrizes] = useState(spin.prizes)
  const [result, setResult] = useState(null)
  const [angle, setAngle] = useState(0)
  const [error, setError] = useState('')
  const timer = useRef(null)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => { open.current = false; clearTimeout(timer.current) }
  }, [])

  const turn = async () => {
    if (phase !== 'ready') return
    setPhase('spinning')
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
      <h2 id="spin-title">Daily Spin</h2>
      <Wheel prizes={prizes} angle={angle} spinning={phase === 'spinning'} won={phase === 'won' ? result.slice : null} />
      {phase === 'won' && <div className="spin-confetti" aria-hidden="true">{CONFETTI.map((i) => <i key={i} style={{ '--i': i }} />)}</div>}
      <div id="spin-text" className="spin-text" aria-live="polite">
        {phase === 'ready' && <p>One free spin a day. Win up to <b>{pointsText(topPrize(prizes))}</b>!</p>}
        {phase === 'spinning' && <p>Good luck…</p>}
        {phase === 'won' && <p className="spin-won"><strong>You won {pointsText(points)}! 🎉</strong>{worth >= 0.01 && `Worth $${worth.toFixed(2)} in game credit. `}Come back tomorrow for your next spin.</p>}
        {phase === 'done' && <p className="spin-won"><strong>You won {pointsText(points)} today</strong>Come back tomorrow for your next spin.</p>}
        {phase === 'soldOut' && <p>Today&apos;s points are all gone. Come back tomorrow!</p>}
        {error && <p className="spin-error" role="alert">{error}</p>}
      </div>
      {['ready', 'spinning'].includes(phase)
        ? <button type="button" className="spin-button" disabled={phase !== 'ready'} onClick={turn}>{phase === 'ready' ? 'Spin' : 'Spinning…'}</button>
        : <button type="button" className="spin-button" onClick={(event) => event.currentTarget.closest('dialog').querySelector('.popup-close').click()}>{phase === 'won' ? 'Great!' : 'Close'}</button>}
      <details className="spin-chances">
        <summary>Prizes and chances</summary>
        <ul>{prizeList(prizes).map((prize) => <li key={prize.points}><b>{pointsText(prize.points)}</b> {prize.chance}%</li>)}</ul>
        <p>There is a total of points to win each day. A prize that is bigger than what is left that day is out of the draw. A new day starts at midnight US Eastern.</p>
      </details>
    </Popup>
  )
}

// On the player's home page while the Daily Spin is on. The wheel opens by itself after signing
// in, once a visit, as long as there is a spin to take; the card opens it again.
export function DailySpinHome({ phone = '', onWon }) {
  const { features } = useRoomFeatures('customer')
  const on = features.daily_spin === true
  const shownKey = `p4p_spin_shown:${phone}`
  const [spin, setSpin] = useState(null)
  const [open, setOpen] = useState(false)
  const here = useRef(false)
  const load = useCallback(() => request(API.Me).then((data) => {
    // An answer from just before the spin was saved must not hide what was won.
    setSpin((current) => (current?.mine && data.spin && !data.spin.mine && data.spin.day === current.day ? current : data.spin))
    return data.spin
  }).catch(() => null), [])

  // The first look, and again on every new day while the app stays open.
  const offer = useCallback(() => load().then((loaded) => {
    if (here.current && loaded && !loaded.mine && !loaded.soldOut && window.sessionStorage.getItem(shownKey) !== loaded.day) setOpen(true)
  }), [load, shownKey])
  useEffect(() => {
    here.current = true
    if (on) offer()
    return () => { here.current = false }
  }, [on, offer])
  // Remembered once it is really on the screen, not when the player left the page before that.
  useEffect(() => { if (open && spin) window.sessionStorage.setItem(shownKey, spin.day) }, [open, spin, shownKey])
  useEffect(() => {
    if (!spin) return undefined
    const check = () => { if (!document.hidden && Date.now() >= Date.parse(spin.nextAt)) offer() }
    const timer = setInterval(check, 30000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [spin, offer])

  const won = (points) => { setSpin((current) => ({ ...current, mine: { points } })); onWon?.() }
  // Read again, in case it was closed while the wheel was turning.
  const close = () => {
    setOpen(false)
    load().then((loaded) => { if (loaded?.mine && !spin.mine) onWon?.() })
  }

  if (!on || !spin) return null
  const ready = !spin.mine && !spin.soldOut
  const text = spin.mine ? `You won ${pointsText(spin.mine.points)} today. Next spin tomorrow.` : spin.soldOut ? "Today's points are all gone. Come back tomorrow!" : `One free spin a day. Win up to ${pointsText(topPrize(spin.prizes))}.`
  return (
    <div className="promo-home spin-home">
      <button type="button" className="promo-card spin-card" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <TilePicture name="spin" className={`promo-picture${ready ? ' is-ready' : ''}`} />
        <span className="promo-copy"><strong>Daily Spin</strong><span>{text}</span></span>
        {ready ? <b className="spin-go">Spin now</b> : <Icon name="chevron" className="promo-go" />}
      </button>
      {open && <SpinPopup key={spin.day} spin={spin} onResult={won} onClose={close} />}
    </div>
  )
}
