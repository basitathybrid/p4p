// Going back brings a page back exactly where it was left, like in an app. Browsers do this too, but only
// when the page is as long as before at that very moment; ours are still loading then, so an iPhone gave up
// and jumped to the top after its swipe. So we keep the places ourselves.
const KEPT = 'p4p_places'
const MOST = 60
const HOLD_MS = 2500

// The places by step in the history, and the last place on each page. The oldest go first.
export function createPlaces(saved = {}) {
  const steps = new Map(saved.steps || [])
  const pages = new Map(saved.pages || [])
  const put = (map, key, y) => {
    map.delete(key)
    map.set(key, y)
    if (map.size > MOST) map.delete(map.keys().next().value)
  }
  return {
    keep(step, page, y) { put(steps, step, y); put(pages, page, y) },
    // Where to go on this page: a number, or null to leave it where it is.
    find({ type, step, page, samePage, hash, keepPlace }) {
      if (type === 'POP') return steps.get(step) ?? (samePage === null || hash ? null : 0)
      if (samePage || hash) return null
      return keepPlace ? pages.get(page) ?? 0 : 0
    },
    saved: () => ({ steps: [...steps], pages: [...pages] }),
  }
}

let places = null
let now = null
let release = () => {}

export function watchPlaces() {
  if (places) return
  let saved
  try { saved = JSON.parse(window.sessionStorage.getItem(KEPT) || '{}') } catch { saved = {} }
  // Kept for a reload and for coming back from another website. The app opened anew starts fresh.
  const way = window.performance.getEntriesByType?.('navigation')[0]?.type
  places = createPlaces(way === 'reload' || way === 'back_forward' ? saved : {})
  window.history.scrollRestoration = 'manual'
  const keep = () => { if (now && !now.holding) places.keep(now.step, now.page, Math.round(window.scrollY)) }
  window.addEventListener('scroll', keep, { passive: true })
  // Before a tap opens another page: a scroll that just ended may not have been told yet.
  window.addEventListener('click', keep, true)
  window.addEventListener('pagehide', () => {
    keep()
    try { window.sessionStorage.setItem(KEPT, JSON.stringify(places.saved())) } catch { /* Only for convenience. */ }
  })
}

// Called as each step of the history is drawn, before it is seen.
export function openPlace({ type, step: key, page, hash, keepPlace }) {
  if (!places) return
  // The first step of every visit has the same key, so the page is part of it.
  const step = `${key} ${page}`
  release()
  const y = places.find({ type, step, page, hash, keepPlace, samePage: now ? now.page === page : null })
  now = { step, page, holding: false }
  if (y === null) places.keep(step, page, Math.round(window.scrollY))
  else if (!y) { window.scrollTo(0, 0); places.keep(step, page, 0) }
  else hold(y)
}

// Goes to the place at once, and keeps it while the rest of the page loads, until the person moves it.
function hold(y) {
  const here = now
  const { body, documentElement: root } = document
  here.holding = true
  places.keep(here.step, here.page, y)
  const go = () => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y) }
  body.style.minHeight = `${y + window.innerHeight}px`
  root.style.overflowAnchor = 'none'
  go()
  const watcher = new ResizeObserver(go)
  const app = document.getElementById('root')
  if (app) watcher.observe(app)
  const touched = ['touchstart', 'wheel', 'keydown', 'pointerdown']
  const end = () => {
    release = () => {}
    here.holding = false
    watcher.disconnect()
    window.clearTimeout(timer)
    touched.forEach((name) => window.removeEventListener(name, end, true))
    body.style.minHeight = ''
    root.style.overflowAnchor = ''
  }
  const timer = window.setTimeout(end, HOLD_MS)
  touched.forEach((name) => window.addEventListener(name, end, { capture: true, passive: true }))
  release = end
}
