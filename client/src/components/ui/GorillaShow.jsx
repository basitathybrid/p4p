import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { mayPlay } from '../../gorilla/rules'
import { isDue, setSeen } from '../../gorilla/seen'
import { closeSound } from '../../gorilla/sound'
import { useRoomFeatures } from '../../roomFeatures'
import { gorillaGate } from '../../setupRules'
import './GorillaShow.css'

const FEATURES_MS = 2500 // for the switches of this game room to come
const VIDEO_MS = 7000 // slower than this: the other pop-ups go on, and he comes another time

const allowed = () => mayPlay({ still: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, connection: navigator.connection })
const busy = () => document.hidden || document.querySelector('dialog[open], [aria-modal="true"]')

// He fills the screen, over everything. A tap, a click or a key sends him away. While the phone keeps the
// sound shut (nothing was touched yet), the first tap opens it instead.
function Stage({ ready, onEnd }) {
  const stage = useRef(null)
  const canvas = useRef(null)
  const [heard, setHeard] = useState(false)
  const end = useRef(onEnd)
  end.current = onEnd

  useEffect(() => {
    let show = null
    let quiet = true
    let asked = false
    let over = false
    const finish = () => { if (!over) { over = true; end.current() } }
    const skip = () => { if (show) show.stop(); else finish() }
    const tap = () => {
      if (show && quiet && !asked) { asked = true; show.hear().catch(() => {}); setHeard(true) } else skip()
    }
    const key = (event) => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) { event.preventDefault(); skip() } }
    // Turned to its other side; a keyboard that closes changes only the height.
    const width = window.innerWidth
    const turned = () => { if (window.innerWidth !== width) skip() }
    const still = (event) => event.preventDefault()
    const element = stage.current
    document.documentElement.classList.add('has-gorilla') // the page behind him stands still
    let begun = false
    const begin = setTimeout(() => {
      begun = true
      element.prepend(ready.video) // some phones only play a video that is on the page
      ready.play({ canvas: canvas.current, video: ready.video, voice: ready.voice, onEnd: finish, onSound: () => { quiet = false; setHeard(true) } })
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
      over = true
      clearTimeout(begin)
      show?.stop()
      if (begun) ready.forget()
      document.documentElement.classList.remove('has-gorilla')
      element.removeEventListener('wheel', still)
      element.removeEventListener('touchmove', still)
      element.removeEventListener('click', tap)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', turned)
      document.removeEventListener('visibilitychange', skip)
    }
  }, [ready])

  return createPortal(
    <div ref={stage} className="gorilla-stage" role="dialog" aria-modal="true" aria-label="The gorilla king">
      <canvas ref={canvas} aria-hidden="true" />
      <span className="gorilla-skip">{heard ? 'Tap to skip' : 'Tap for sound'}</span>
    </div>,
    document.body,
  )
}

// On the player's home page, first of all: after a sign-in, and once a day, the gorilla king jumps out of the banner.
// The platform owner switches him on for a game room (server/roomFeatures.js).
export function GorillaShow() {
  const { features } = useRoomFeatures('customer')
  const known = Object.keys(features).length > 0
  const on = features.gorilla_show === true
  const [ready, setReady] = useState(null)
  // A new day while the app stayed open: he comes when the player is back.
  const [visit, setVisit] = useState(0)
  useEffect(() => {
    const back = () => { if (!document.hidden) setVisit((count) => count + 1) }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [])

  const playing = ready !== null
  useEffect(() => {
    if (playing) return undefined
    const goOn = () => { closeSound(); gorillaGate.set(true) }
    if (!known) {
      const timer = setTimeout(goOn, FEATURES_MS)
      return () => clearTimeout(timer)
    }
    if (!on || !isDue() || !allowed() || busy()) { goOn(); return undefined }
    let gone = false
    const timer = setTimeout(() => { gone = true; goOn() }, VIDEO_MS)
    import('../../gorilla/show')
      .then(async ({ play, prepare }) => {
        const loaded = await prepare()
        if (gone) { loaded.forget(); return }
        if (busy()) { loaded.forget(); goOn(); return }
        clearTimeout(timer)
        setSeen()
        gorillaGate.set(false)
        setReady({ ...loaded, play })
      })
      .catch(() => { if (!gone) goOn() })
    return () => { gone = true; clearTimeout(timer) }
  }, [known, on, visit, playing])
  // Leaving the home page: the next visit decides again.
  useEffect(() => () => gorillaGate.set(false), [])

  return ready && <Stage ready={ready} onEnd={() => { setReady(null); gorillaGate.set(true) }} />
}
