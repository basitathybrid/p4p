import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import king from '../../assets/diamond-show/king.jpg'
import kingShape from '../../assets/diamond-show/king-mask.png'
import kingFilm from '../../assets/diamond-show/king.mp4'
import sharpFilm from '../../assets/diamond-show/king-sharp.mp4'
import logo from '../../assets/diamond-show/logo.jpg'
import logoShape from '../../assets/diamond-show/logo-mask.png'
import { moveKing } from '../../diamond/movingKing'
import { bestFilm } from '../../diamond/bestFilm'
import { paintRays, raysPicture } from '../../diamond/rays'
import { isShown, saveSeen } from '../../diamond/seen'
import { playShow } from '../../diamond/sound'
import { runSparks } from '../../diamond/sparks'
import { TIMES } from '../../diamond/times'
import { diamondGate, gorillaGate } from '../../setupRules'
import { BIRTHDAY_AMOUNTS } from '../../birthdayAmounts'
import './DiamondShow.css'

const PICTURES = [king, kingShape, logo, logoShape]
const PICTURES_MS = 20000 // slower than this: Home goes on, and the show comes another time
const FILM_MS = 20000 // it is seen only once, so it waits this long for the film; then the still picture of him is shown
const LEAVE_MS = 450 // as long as .is-leaving in DiamondShow.css
const busy = () => document.hidden || document.querySelector('dialog[open], [aria-modal="true"], .global-loader')
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const loaded = (src) => new Promise((resolve, reject) => { const picture = new Image(); picture.onload = () => (picture.decode?.() || Promise.resolve()).then(resolve, resolve); picture.onerror = reject; picture.src = src })
// The whole film before the show starts, so it never stops halfway. It is fetched once, after the small pictures and
// behind everything else Home needs, also while the gorilla still plays. Null: the still picture is shown.
let coming = null
const pictures = () => Promise.all(PICTURES.map(loaded))
const film = () => {
  if (calm()) return Promise.resolve(null)
  if (coming) return coming.film
  const stop = new AbortController()
  const one = { stop: () => stop.abort() }
  one.film = pictures().then(() => bestFilm(sharpFilm, kingFilm)).then((src) => fetch(src, { signal: stop.signal, priority: 'low' })).then(async (answer) => {
    if (!answer.ok) throw new Error('The film did not load.')
    return URL.createObjectURL(new Blob([await answer.blob()], { type: 'video/mp4' }))
  }).catch(() => { if (coming === one) coming = null; return null })
  coming = one
  return one.film
}
const forgetFilm = () => {
  const one = coming
  coming = null
  one?.stop()
  one?.film.then((src) => { if (src) URL.revokeObjectURL(src) })
}
const buzz = (pattern) => { try { navigator.vibrate?.(pattern) } catch { /* not on this phone */ } }

const LEAVES = [[8, 96, -8], [2, 78, 4], [1, 59, 16], [5, 41, 30], [14, 25, 44], [26, 12, 60]]
function Laurel({ side }) {
  return (
    <svg className={`ds-laurel is-${side}`} viewBox="-14 -4 60 120" aria-hidden="true">
      <path d="M38 112C14 98 2 62 28 8" fill="none" stroke="url(#ds-gold)" strokeWidth="2.6" strokeLinecap="round" />
      {LEAVES.map(([x, y, turn]) => (
        <g key={y} transform={`translate(${x + 8} ${y})`} fill="url(#ds-gold)">
          <path d="M0 0C-13-3-17-13-15-23-5-20 2-11 0 0Z" transform={`rotate(${turn - 14})`} />
          <path d="M0 0C-7-10-5-19 2-26 9-17 9-8 0 0Z" transform={`rotate(${turn + 26}) scale(.86)`} />
        </g>
      ))}
    </svg>
  )
}

const line = { fill: 'none', stroke: 'url(#ds-gold)', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }
const ICONS = {
  cashback: (value) => <><path {...line} d="M6 21a18.5 18.5 0 0 1 32.5-9M42 27a18.5 18.5 0 0 1-32.5 9M39.5 4.5v8.5H31M8.5 43.5V35H17" /><text x="24" y="29" textAnchor="middle" fill="url(#ds-gold)" fontSize="13.5" fontWeight="800">{value}%</text></>,
  birthday: () => <path {...line} d="M8 21h32v21H8zM5 13h38v8H5zM24 13v29M24 13c-4-10-15-9-13-3 1 3 7 3 13 3ZM24 13c4-10 15-9 13-3-1 3-7 3-13 3Z" />,
  days: (value) => <><path {...line} d="M7 9h34v33H7zM7 18h34M15 5v7M33 5v7" /><text x="24" y="35.5" textAnchor="middle" fill="url(#ds-gold)" fontSize="14.5" fontWeight="800">{value}</text></>,
}

const Stone = () => <svg viewBox="0 0 27 22" aria-hidden="true"><path d="M6 1h15l5 7-12.5 13L1 8Z" fill="#b98cff" /><path d="M6 1l3 7h9l3-7ZM9 8l4.5 13L18 8Z" fill="#efe4ff" /><path d="M1 8h25" stroke="#fff" strokeWidth="1.2" /></svg>

function Show({ says, film, onDone }) {
  const stage = useRef(null)
  const video = useRef(null)
  const moved = useRef(null)
  const canvas = useRef(null)
  const rays = useRef(null)
  const button = useRef(null)
  const audio = useRef(null)
  const [leaving, setLeaving] = useState(false)
  const [quiet, setQuiet] = useState(false)
  const [still] = useState(calm)
  const [moving, setMoving] = useState(false)
  const perks = [
    says.cashback > 0 && { icon: ICONS.cashback(says.cashback), text: `${says.cashback}% Cashback`, id: 'cashback' },
    says.birthday && { icon: ICONS.birthday(), text: `$${BIRTHDAY_AMOUNTS.Diamond} Birthday Reward`, id: 'birthday' },
    says.days > 0 && { icon: ICONS.days(says.days), text: `${says.days} ${Number(says.days) === 1 ? 'Day' : 'Days'}`, id: 'days' },
  ].filter(Boolean)
  const count = perks.length

  useEffect(() => {
    // Nothing behind it can be used or scrolled, with a finger or with the keyboard.
    const page = document.getElementById('root')
    const before = document.activeElement
    page.inert = true
    paintRays(rays.current)
    stage.current.focus({ preventScroll: true })
    const hold = (event) => event.preventDefault()
    const element = stage.current
    element.addEventListener('touchmove', hold, { passive: false })
    element.addEventListener('wheel', hold, { passive: false })
    const startedAt = performance.now()
    const ready = setTimeout(() => button.current?.focus({ preventScroll: true }), still ? 0 : (TIMES.button + .5) * 1000)
    if (still) return () => { page.inert = false; before?.focus?.({ preventScroll: true }); clearTimeout(ready) }

    const middle = (selector) => { const box = element.querySelector(selector)?.getBoundingClientRect(); return box && { x: box.left + box.width / 2, y: box.top + box.height / 2, w: box.width } }
    const stopSparks = runSparks(canvas.current, () => ({ hands: middle('.ds-spark'), head: middle('.ds-shine'), words: middle('.ds-title') }), startedAt, () => { element.dataset.light = 'yes' })
    const stopKing = film ? moveKing(moved.current, video.current, { startedAt, begin: TIMES.king, latest: TIMES.catch - .4, onMoving: () => setMoving(true) }) : null
    const buzzes = [[TIMES.catch, 60], [TIMES.crowned, 50], [TIMES.diamond, 40], [TIMES.unlocked, [90, 40, 60]]].map(([at, pattern]) => setTimeout(() => buzz(pattern), at * 1000))
    // The sound: at once where the phone allows it, otherwise from the first touch on.
    let playing = false
    const sound = async () => {
      if (playing) return
      try {
        audio.current ||= new (window.AudioContext || window.webkitAudioContext)()
        if (audio.current.state !== 'running') await Promise.race([audio.current.resume(), new Promise((resolve) => { setTimeout(resolve, 250) })])
        if (playing) return
        if (audio.current?.state !== 'running') { setQuiet(true); return }
        playing = true
        setQuiet(false)
        playShow(audio.current, (performance.now() - startedAt) / 1000, count)
      } catch { /* no sound on this device */ }
    }
    sound()
    const touches = ['touchend', 'click', 'keydown']
    touches.forEach((name) => element.addEventListener(name, sound))
    return () => {
      page.inert = false
      before?.focus?.({ preventScroll: true })
      clearTimeout(ready)
      buzzes.forEach(clearTimeout)
      stopSparks()
      stopKing?.()
      const open = audio.current
      audio.current = null
      open?.close().catch(() => {})
    }
  }, [count, still, film])

  const go = () => {
    if (leaving) return
    setLeaving(true)
    saveSeen()
    setTimeout(onDone, LEAVE_MS)
  }

  const style = {
    ...Object.fromEntries(Object.entries(TIMES).map(([name, seconds]) => [`--t-${name.toLowerCase()}`, `${seconds}s`])),
    '--king': `url("${kingShape}")`, '--logo': `url("${logoShape}")`,
  }
  return createPortal(
    <div ref={stage} className={`diamond-show${still ? ' is-still' : ''}${leaving ? ' is-leaving' : ''}`} style={style} role="dialog" aria-modal="true" aria-labelledby="ds-title" tabIndex={-1}>
      <svg width="0" height="0" className="ds-defs" aria-hidden="true"><linearGradient id="ds-gold" x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop offset="0" stopColor="#fff6cf" /><stop offset=".45" stopColor="#ffcf45" /><stop offset="1" stopColor="#f08c10" /></linearGradient></svg>
      <div className="ds-back" aria-hidden="true"><canvas ref={rays} className="ds-rays" /><i className="ds-beam" /></div>
      <div className="ds-stage">
        <div className="ds-art" aria-hidden="true">
          <i className="ds-shine is-behind" />
          <div className={`ds-king${moving ? ' is-moving' : ''}`}>
            <img src={king} alt="" draggable="false" />
            {film && <><canvas ref={moved} width="2" height="2" /><video ref={video} src={film} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} /></>}
          </div>
          <i className="ds-shine" />
          <i className="ds-ring" />
          <i className="ds-spark" />
          <img className="ds-logo" src={logo} alt="" draggable="false" />
        </div>
        <canvas ref={canvas} className="ds-sparks" aria-hidden="true" />
        <div className="ds-words">
          <p className="ds-brand"><span>PLAY<b>4</b>PERKS</span></p>
          <h1 id="ds-title" className="ds-title">
            <span className="ds-diamond" data-text="DIAMOND STATUS">DIAMOND STATUS</span>{' '}
            <span className="ds-unlocked"><Laurel side="left" /><span data-text="UNLOCKED">UNLOCKED</span><Laurel side="right" /></span>
          </h1>
          <p className="ds-ribbon"><span><Stone />Welcome to Diamond<Stone /></span></p>
          {count > 0 && (
            <ul className="ds-perks">
              {perks.map((perk, index) => (
                <li key={perk.id} style={{ '--n': index }}><svg viewBox="0 0 48 48" aria-hidden="true">{perk.icon}</svg><span>{perk.text}</span></li>
              ))}
            </ul>
          )}
          <button ref={button} type="button" className="ds-go" onClick={go}>CONTINUE <svg viewBox="0 0 12 20" aria-hidden="true"><path d="M2 2l8 8-8 8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
        </div>
      </div>
      <i className="ds-flash" aria-hidden="true" />
      {quiet && !leaving && <span className="ds-quiet" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>}
    </div>,
    document.body,
  )
}

// On Home, after the gorilla if he comes and before every other pop-up: a player of Freeplay Kingz who is Diamond for
// the first time. It cannot be skipped; only CONTINUE, at its end, closes it (Damian, 2026-12-31).
export function DiamondOpening({ usage }) {
  const says = usage?.diamond_show || null
  const wanted = Boolean(says)
  const [show, setShow] = useState(null)
  const gorillaDone = useSyncExternalStore(gorillaGate.subscribe, gorillaGate.isClear)
  const latest = useRef(says)
  latest.current = says

  useEffect(() => {
    if (show) return undefined
    if (!wanted) { diamondGate.set(true); return undefined }
    if (isShown()) { saveSeen(); diamondGate.set(true); return undefined } // it could not be saved before
    diamondGate.set(false)
    film()
    if (!gorillaDone) return undefined
    let look = 0
    let gone = false
    const giveUp = () => { if (!gone) { gone = true; diamondGate.set(true) } }
    const timer = setTimeout(giveUp, PICTURES_MS)
    const late = new Promise((resolve) => { setTimeout(resolve, FILM_MS, null) })
    Promise.all([pictures().then(() => clearTimeout(timer)), Promise.race([film(), late])]).then(([, src]) => {
      if (gone) return
      raysPicture()
      const start = () => {
        if (busy() || !gorillaGate.isClear()) return
        clearInterval(look)
        setShow({ says: latest.current, film: src })
      }
      look = setInterval(start, 150)
      start()
    }).catch(() => { clearTimeout(timer); giveUp() })
    return () => { gone = true; clearTimeout(timer); clearInterval(look) }
  }, [show, wanted, gorillaDone])
  // Leaving Home: nothing there waits for it any more.
  useEffect(() => () => diamondGate.set(true), [])

  return show && <Show says={show.says} film={show.film} onDone={() => { forgetFilm(); setShow(null); diamondGate.set(true) }} />
}
