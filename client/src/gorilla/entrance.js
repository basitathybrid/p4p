// The gorilla opens a game room: the room list starts him, he covers the change of page, and the new page
// is behind the glass when it breaks. Opening the app on Home, already signed in, brings him out of the banner
// (GorillaOpening.jsx). GorillaShow.jsx draws him, outside the pages, so he stays while they change.

import { gorillaGate } from '../setupRules.js'
import { forgetOpening, setCame } from './opening.js'
import { mayPlay } from './rules.js'
import { restSound, openSound } from './sound.js'

const LATE_MS = 1200 // after the tap; later than this the room just opens

let current = null
let visits = 0
const listeners = new Set()
const set = (value) => { current = value; listeners.forEach((listener) => listener()) }

export const entranceStore = {
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  get: () => current,
}

export const allowed = () => mayPlay({ still: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, connection: navigator.connection })

// While the player looks at the list: his video and sound are fetched. Answers with a way to drop them.
let waiting = null
export function getGorillaReady() {
  if (!allowed()) return () => {}
  const mine = { ready: null }
  mine.loading = import('./show.js').then(async ({ play, prepare }) => { mine.ready = { ...(await prepare()), play }; if (mine.dropped) mine.ready.forget(); return mine.ready }).catch(() => null)
  waiting = mine
  return () => {
    if (waiting === mine) waiting = null
    if (mine.used) return
    mine.dropped = true
    mine.ready?.forget()
  }
}

// Inside the tap on the room. `from` is the logo's place. Resolves once he hides the page (or it is over, or he
// cannot come) with { showing, stop }; the caller then opens the page. `isReady` tells when that page can be seen.
export async function gorillaEnters({ from, isReady }) {
  const mine = waiting
  forgetOpening()
  if (!mine || !allowed()) return { showing: false, stop() {} }
  openSound()
  const ready = await Promise.race([mine.loading, new Promise((resolve) => setTimeout(resolve, LATE_MS, null))])
  if (!ready || mine.dropped || document.hidden) { restSound(); return { showing: false, stop() {} } }
  mine.used = true
  setCame()
  gorillaGate.set(false)
  return new Promise((resolve) => {
    const show = { id: ++visits, ready, from, isReady, end: null }
    const answer = { showing: true, stop: () => show.end?.() }
    set({ ...show, onStarted: (stop) => { show.end = stop }, onCovered: () => resolve(answer), onEnd: () => { set(null); gorillaGate.set(true); resolve(answer) } })
  })
}

// Out of the banner on Home and back into it. `ready` is his video and sound with the way to play them; `from()` tells
// where the banner is once he may start.
export function gorillaVisits({ ready, from }) {
  setCame()
  openSound() // nothing was touched: some browsers and installed apps allow it all the same
  gorillaGate.set(false)
  set({ id: ++visits, ready, from, goesBack: true, isReady: () => true, onStarted() {}, onCovered() {}, onEnd: () => { set(null); gorillaGate.set(true) } })
}
