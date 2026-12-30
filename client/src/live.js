// Keeps an open app up to date by itself, also one opened from a Home Screen that is never reloaded:
//  1. What staff change. The server keeps a mark per game room (server/roomChanges.js). When it moves,
//     or the player comes back to the app, the pages fetch their data again, quietly.
//  2. A new version of the app. It is loaded at a moment nobody notices: coming back to the app, opening
//     another page, or after a minute without a touch. Never while something is typed or a window is open.
import { useEffect, useState } from 'react'
import config from './config'
import { isNewVersion, mayReload, versionOf } from './liveRules'

export const REFRESH_EVENT = 'p4p:refresh'
const TRIED_KEY = 'p4p_updated_to'
const MARK_MS = 30000
const VERSION_MS = 5 * 60000
const AWAY_MS = 5000
const TOKENS = [[/^\/customer(\/|$)/i, 'p4p_customer_token'], [/^\/supervisor(\/|$)/i, 'p4p_supervisor_token'], [/^\/basic-user(\/|$)/i, 'p4p_basic_token']]

const plain = (url) => fetch(url, { cache: 'no-store' })
const tokenKey = () => TOKENS.find(([pages]) => pages.test(window.location.pathname))?.[1]

// ---------- Newest data ----------

let mark = null
let refreshTimer = 0

// Several reasons at once fetch only once.
function refreshSoon(wait = 0) {
  window.clearTimeout(refreshTimer)
  refreshTimer = window.setTimeout(() => window.dispatchEvent(new Event(REFRESH_EVENT)), wait)
}

async function readMark({ quiet = false } = {}) {
  const key = tokenKey()
  const token = key && window.localStorage.getItem(key)
  if (!token) return
  try {
    const response = await fetch(config.REST_API.Updates, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
    if (!response.ok) return
    const latest = `${token.slice(-24)}:${(await response.json()).mark}`
    const [before, moved] = [mark, mark !== null && mark !== latest]
    mark = latest
    if (!moved || before.split(':')[0] !== latest.split(':')[0]) return
    // Spread a little, so all open apps do not ask in the same moment.
    if (!quiet) refreshSoon(Math.random() * 3000)
    // The server restarted: probably a new version.
    if (before.split('.')[0] !== latest.split('.')[0]) lookForVersion()
  } catch {
    // No connection: the next look will tell.
  }
}

// Goes up when a page should fetch its data again: add it to what its loading effect depends on.
export function useRefreshes() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const next = () => setCount((value) => value + 1)
    window.addEventListener(REFRESH_EVENT, next)
    return () => window.removeEventListener(REFRESH_EVENT, next)
  }, [])
  return count
}

// ---------- Newest version ----------

let running = null
let latest = null
let seenAt = 0
let wait = 0
let lastTouch = Date.now()
let loading = false
const typed = new Set()

// Something the person would lose: typed or chosen and still on the page, an open window, a camera or a game.
function isBusy() {
  for (const field of typed) if (!field.isConnected) typed.delete(field)
  const unsaved = [...typed].some((field) => !['INPUT', 'TEXTAREA'].includes(field.tagName) || ['checkbox', 'radio', 'file'].includes(field.type) || field.value)
  return unsaved || Boolean(document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"], video, main iframe, .mini-game-page iframe, .game-play-stage iframe'))
}

// Everything the new version needs is there: during an installation it can be half copied, or the API off.
async function isInstalled(files) {
  try {
    const [api, ...answers] = await Promise.all([plain(config.REST_API.Updates), ...files.map(plain)])
    return api.status < 500 && answers.every((answer) => answer.ok && /javascript|css/.test(answer.headers.get('content-type') || ''))
  } catch {
    return false
  }
}

function alreadyTried() {
  try {
    return window.sessionStorage.getItem(TRIED_KEY) === latest.join()
  } catch {
    return true // It cannot be remembered, so it could go round and round.
  }
}

async function update(reason) {
  if (!latest || loading || alreadyTried()) return
  const may = () => mayReload({ reason, busy: isBusy(), idleMs: Date.now() - lastTouch, seenMs: Date.now() - seenAt, wait })
  if (!may()) return
  loading = true
  // Asked again after the check: the person may have started typing meanwhile.
  const ready = await isInstalled(latest)
  loading = false
  if (!ready || (reason !== 'broken' && !may())) return
  window.sessionStorage.setItem(TRIED_KEY, latest.join())
  window.location.reload()
}

async function lookForVersion() {
  if (!running) return
  try {
    const response = await plain('/index.html')
    if (!response.ok) return
    const found = versionOf(await response.text())
    if (!isNewVersion(running, found)) { latest = null; return }
    if (latest?.join() === found.join()) return
    latest = found
    seenAt = Date.now()
    wait = Math.random() * 60000
  } catch {
    // No connection: the next look will tell.
  }
}

// The app opened another page: nothing is typed there yet.
export function pageOpened() {
  update('page')
}

// Called once, before the page is drawn.
export function watchLive() {
  running = versionOf(document.documentElement.outerHTML)
  if (!running.length) running = null // On our own computers there are no built files.
  const remember = ({ target, isTrusted }) => { if (isTrusted && target?.isConnected) typed.add(target) }
  document.addEventListener('input', remember, true)
  document.addEventListener('change', remember, true)
  for (const name of ['pointerdown', 'keydown', 'scroll', 'touchmove']) window.addEventListener(name, () => { lastTouch = Date.now() }, { capture: true, passive: true })

  let hiddenAt = document.hidden ? Date.now() : 0
  const back = async () => {
    if (document.hidden) { hiddenAt = hiddenAt || Date.now(); return }
    const away = hiddenAt ? Date.now() - hiddenAt : 0
    hiddenAt = 0
    if (away < AWAY_MS) return
    refreshSoon()
    readMark({ quiet: true })
    await lookForVersion()
    update('back')
  }
  document.addEventListener('visibilitychange', back)
  window.addEventListener('pageshow', (event) => { if (event.persisted) { hiddenAt = hiddenAt || 1; back() } })
  window.addEventListener('online', () => { refreshSoon(1000); lookForVersion() })
  // A part of the old version that is no longer on the server.
  window.addEventListener('vite:preloadError', async () => { await lookForVersion(); update('broken') })

  readMark()
  window.setInterval(() => { if (!document.hidden) { readMark(); update('idle') } }, MARK_MS)
  window.setInterval(() => { if (!document.hidden) lookForVersion() }, VERSION_MS)
}
