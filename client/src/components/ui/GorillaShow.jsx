import { useEffect, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { entranceStore } from '../../gorilla/entrance'
import './GorillaShow.css'

// He fills the screen, over everything. A tap, a click or a key sends him away.
function Stage({ entrance }) {
  const stage = useRef(null)
  const canvas = useRef(null)

  useEffect(() => {
    const { ready, from, isReady, onStarted, onCovered, onEnd } = entrance
    let stop = null
    let over = false
    const finish = () => { if (!over) { over = true; onEnd() } }
    const skip = () => { if (stop) stop(); else finish() }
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
      ready.play({ canvas: canvas.current, video: ready.video, voice: ready.voice, from, isReady, onCovered, onBreak: () => element.classList.add('is-broken'), onEnd: finish })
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
      clearTimeout(begin)
      if (begun) { over = true; stop?.(); ready.forget() }
      element.removeEventListener('wheel', still)
      element.removeEventListener('touchmove', still)
      element.removeEventListener('click', skip)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', turned)
      document.removeEventListener('visibilitychange', skip)
    }
  }, [entrance])

  return createPortal(
    <div ref={stage} className="gorilla-stage" role="dialog" aria-modal="true" aria-label="The gorilla king">
      <canvas ref={canvas} aria-hidden="true" />
      <span className="gorilla-skip">Tap to skip</span>
    </div>,
    document.body,
  )
}

// The gorilla king jumps out of a game room's logo when a player opens the room (gorilla/entrance.js).
// The platform owner switches him on for a room (server/roomFeatures.js).
export function GorillaShow() {
  const entrance = useSyncExternalStore(entranceStore.subscribe, entranceStore.get)
  return entrance && <Stage entrance={entrance} />
}
