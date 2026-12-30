import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { mayPlay, seenMark } from '../../gorilla/rules'
import { useRoomFeatures } from '../../roomFeatures'
import { gorillaGate } from '../../setupRules'
import './GorillaShow.css'

const SEEN_KEY = 'p4p_gorilla_seen'
const FEATURES_MS = 2500 // for the switches of this game room to come
const VIDEO_MS = 7000 // slower than this: the other pop-ups go on, and he comes another time

const mark = () => seenMark(window.localStorage.getItem('p4p_customer_token'))
const due = () => { try { return window.localStorage.getItem(SEEN_KEY) !== mark() } catch { return false } }
const allowed = () => mayPlay({ still: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, connection: navigator.connection })
const busy = () => document.hidden || document.querySelector('dialog[open], [aria-modal="true"]')

// He fills the screen, over everything. A tap, a click or a key sends him away.
function Stage({ ready, onEnd }) {
  const stage = useRef(null)
  const canvas = useRef(null)
  const end = useRef(onEnd)
  end.current = onEnd

  useEffect(() => {
    let stop = null
    let over = false
    const finish = () => { if (!over) { over = true; end.current() } }
    const skip = () => { if (stop) stop(); else finish() }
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
      ready.play({ canvas: canvas.current, video: ready.video, onEnd: finish })
        .then((stopIt) => { if (over) stopIt(); else stop = stopIt })
        .catch(finish)
    })
    element.addEventListener('wheel', still, { passive: false })
    element.addEventListener('touchmove', still, { passive: false })
    element.addEventListener('click', skip)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', turned)
    document.addEventListener('visibilitychange', skip)
    return () => {
      over = true
      clearTimeout(begin)
      stop?.()
      if (begun) ready.forget()
      document.documentElement.classList.remove('has-gorilla')
      element.removeEventListener('wheel', still)
      element.removeEventListener('touchmove', still)
      element.removeEventListener('click', skip)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', turned)
      document.removeEventListener('visibilitychange', skip)
    }
  }, [ready])

  return createPortal(
    <div ref={stage} className="gorilla-stage" role="dialog" aria-modal="true" aria-label="The gorilla king. Tap to skip.">
      <canvas ref={canvas} aria-hidden="true" />
      <span className="gorilla-skip">Tap to skip</span>
    </div>,
    document.body,
  )
}

// On the player's home page, first of all: once a day the gorilla king jumps out of the banner.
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
    const goOn = () => gorillaGate.set(true)
    if (!known) {
      const timer = setTimeout(goOn, FEATURES_MS)
      return () => clearTimeout(timer)
    }
    if (!on || !due() || !allowed() || busy()) { goOn(); return undefined }
    let gone = false
    const timer = setTimeout(() => { gone = true; goOn() }, VIDEO_MS)
    import('../../gorilla/show')
      .then(async ({ play, prepare }) => {
        const loaded = await prepare()
        if (gone) { loaded.forget(); return }
        if (busy()) { loaded.forget(); goOn(); return }
        clearTimeout(timer)
        try { window.localStorage.setItem(SEEN_KEY, mark()) } catch { /* he may come again today */ }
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
