import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { entranceStore } from '../../gorilla/entrance'
import { openSound, readySound } from '../../gorilla/sound'
import logo from '../../assets/diamond-show/logo.jpg'
import logoShape from '../../assets/diamond-show/logo-mask.png'
import './GorillaShow.css'

const LEAVE_MS = 300 // as long as .is-leaving in GorillaShow.css

// The app was opened and nothing was touched yet, so the phone keeps every sound shut: one tap on this screen lets
// him start with his howl (Damian: "still muted"). Where the sound is open already, nobody sees it.
function Enter({ onEnter }) {
  const [state, setState] = useState('looking')
  const screen = useRef(null)
  const entered = useRef(onEnter)
  useEffect(() => { entered.current = onEnter })
  useEffect(() => {
    let gone = false
    readySound().then((open) => { if (gone) return; if (open) { setState('done'); entered.current() } else setState('asking') })
    return () => { gone = true }
  }, [])
  useEffect(() => {
    if (state === 'asking') {
      const hold = (event) => event.preventDefault()
      const element = screen.current
      element.focus({ preventScroll: true })
      element.addEventListener('wheel', hold, { passive: false })
      return () => element.removeEventListener('wheel', hold)
    }
    if (state !== 'leaving') return undefined
    const timer = setTimeout(setState, LEAVE_MS, 'done')
    return () => clearTimeout(timer)
  }, [state])

  const enter = async () => {
    if (state !== 'asking') return
    openSound()
    setState('leaving')
    await readySound()
    entered.current()
  }
  if (state === 'looking' || state === 'done') return null
  return createPortal(
    <div className={`gorilla-enter${state === 'leaving' ? ' is-leaving' : ''}`} role="dialog" aria-modal="true" aria-label="Freeplay Kingz" ref={screen} tabIndex={-1} onClick={enter} onKeyDown={(event) => { if (event.target === screen.current && ['Enter', ' '].includes(event.key)) { event.preventDefault(); enter() } }}>
      <img src={logo} alt="" draggable="false" style={{ '--logo': `url("${logoShape}")` }} />
      <button type="button">{window.matchMedia('(hover: hover) and (pointer: fine)').matches ? 'Click' : 'Tap'} to enter</button>
    </div>,
    document.body,
  )
}

// Opened from Home he waits for the sound; from the room list the tap on the room already gave it.
function Visit({ entrance }) {
  const [started, setStarted] = useState(!entrance.goesBack)
  const enter = () => {
    // Signed out or somewhere else by now: there is no banner to come out of.
    if (entrance.from()) setStarted(true)
    else { entrance.ready.forget(); entrance.onEnd() }
  }
  return <>{started && <Stage entrance={entrance} />}{entrance.goesBack && <Enter onEnter={enter} />}</>
}

// He fills the screen, over everything. A tap, a click or a key sends him away. Should the sound still be shut,
// the first tap opens it.
function Stage({ entrance }) {
  const stage = useRef(null)
  const canvas = useRef(null)
  const [quiet, setQuiet] = useState(Boolean(entrance.goesBack))

  useEffect(() => {
    const { ready, from, goesBack, isReady, onStarted, onCovered, onEnd } = entrance
    let show = null
    let silent = Boolean(goesBack)
    let over = false
    const finish = () => { if (!over) { over = true; onEnd() } }
    const skip = () => { if (show) show.stop(); else finish() }
    const heard = () => { silent = false; setQuiet(false) }
    const tap = () => { if (show && silent) { heard(); show.hear().catch(() => {}) } else skip() }
    const key = (event) => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) { event.preventDefault(); skip() } }
    // Turned to its other side; a keyboard that closes changes only the height.
    const width = window.innerWidth
    const turned = () => { if (window.innerWidth !== width) skip() }
    const still = (event) => event.preventDefault()
    const element = stage.current
    onStarted(skip)
    let begun = false
    const begin = setTimeout(() => {
      begun = true
      element.prepend(ready.video) // some phones only play a video that is on the page
      ready.play({ canvas: canvas.current, video: ready.video, voice: ready.voice, from: goesBack ? from() : from, goesBack, isReady, onSound: heard, onCovered, onBreak: () => element.classList.add('is-broken'), onEnd: finish })
        .then((started) => { if (over) started.stop(); else show = started })
        .catch(finish)
    })
    element.addEventListener('wheel', still, { passive: false })
    element.addEventListener('touchmove', still, { passive: false })
    element.addEventListener('click', tap)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', turned)
    document.addEventListener('visibilitychange', skip)
    return () => {
      clearTimeout(begin)
      if (begun) { over = true; show?.stop(); ready.forget() }
      element.removeEventListener('wheel', still)
      element.removeEventListener('touchmove', still)
      element.removeEventListener('click', tap)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', turned)
      document.removeEventListener('visibilitychange', skip)
    }
  }, [entrance])

  return createPortal(
    <div ref={stage} className="gorilla-stage" role="dialog" aria-modal="true" aria-label="The gorilla king">
      <canvas ref={canvas} aria-hidden="true" />
      {quiet ? (
        <span className="gorilla-skip is-quiet" role="img" aria-label="Sound is off. Tap to hear him.">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5l5 4v-13l-5 4H4z" fill="currentColor" /><path d="m16 9.5 5 5m0-5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </span>
      ) : <span className="gorilla-skip">Tap to skip</span>}
    </div>,
    document.body,
  )
}

// The gorilla king jumps out of a game room's logo when a player opens the room, and out of
// the banner when they open the app (gorilla/entrance.js).
// The platform owner switches him on for a room (server/roomFeatures.js).
export function GorillaShow() {
  const entrance = useSyncExternalStore(entranceStore.subscribe, entranceStore.get)
  return entrance && <Visit key={entrance.id} entrance={entrance} />
}
