// Notifications on this phone or computer, also while Play4Perks is closed (public/sw.js shows
// them; server/pushNotifications.js and staffPush.js send them). Each player or staff member switches
// them on, on each device.
import { deviceOf, installWay } from './installApp.js'

export const HIDE_DAYS = 30

// Whose notifications this page is about: loadPush says so when their pages open.
const ROLES = {
  customer: { tokenKey: 'p4p_customer_token', hiddenKey: 'p4p_push_hidden_at', pages: /^\/customer(\/|\?|$)/ },
  supervisor: { tokenKey: 'p4p_supervisor_token', hiddenKey: 'p4p_staff_push_hidden_at', pages: /^\/supervisor(\/|\?|$)/ },
  basic: { tokenKey: 'p4p_basic_token', hiddenKey: 'p4p_basic_push_hidden_at', pages: /^\/basic-user(\/|\?|$)/ },
}

// What the player can do here:
// 'ask' (one tap switches them on), 'blocked' (said no before: only the phone's own settings can
// change it), 'install' (iPhone and iPad: only from the Home Screen), 'update' (an iPhone older
// than iOS 16.4), 'inapp' (inside Facebook and the like), or null (this browser has none).
export function pushWay({ userAgent = '', touchPoints = 0, standalone = false, supported = false, permission = 'default' }) {
  if (installWay({ userAgent, touchPoints, standalone }) === 'inapp') return 'inapp'
  const device = deviceOf({ userAgent, touchPoints })
  if (device === 'iphone' || device === 'ipad') {
    if (!standalone) return 'install'
    if (!supported) return 'update'
  }
  if (!supported) return null
  return permission === 'denied' ? 'blocked' : 'ask'
}

export function lineHidden(hiddenAt, now = Date.now()) {
  const at = Number(hiddenAt)
  return at > 0 && now - at < HIDE_DAYS * 24 * 60 * 60 * 1000
}

// The server's key as the browser wants it.
export function keyBytes(text) {
  const plain = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(plain, (letter) => letter.charCodeAt(0))
}

const read = (key) => { try { return window.localStorage.getItem(key) } catch { return null } }

// known: whether we have heard from the server; until then nothing is offered.
// promos: a player's second switch. off (kinds not wanted) and quiet ({ from, to } or null): a supervisor's.
let state = { known: false, way: null, on: false, promos: true, off: [], quiet: null, busy: false, hidden: false, problem: '' }
let role = 'customer'
let urls = {}
let serverKey = null
let loadedFor = null
const listeners = new Set()

export const pushStore = {
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  get: () => state,
}

function update(change) {
  state = { ...state, ...change }
  listeners.forEach((listener) => listener())
}

function currentWay() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  return pushWay({
    userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints, supported,
    standalone: navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches,
    permission: supported ? Notification.permission : 'default',
  })
}

async function call(path, method, body, token = read(ROLES[role].tokenKey)) {
  const response = await fetch(`${urls[role]}${path}`, {
    method, cache: 'no-store', keepalive: Boolean(body),
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

// This device's address for notifications, if it has one.
async function subscription() {
  if (!('serviceWorker' in navigator)) return null
  const registration = await navigator.serviceWorker.getRegistration('/')
  return (await registration?.pushManager?.getSubscription()) || null
}

// Called once, before the page is drawn: a tap on a notification while the app is open.
export function watchPush(byRole) {
  urls = byRole
  navigator.serviceWorker?.addEventListener('message', ({ data }) => {
    if (data?.type !== 'p4p-open') return
    if (Object.values(ROLES).some(({ pages, tokenKey }) => pages.test(data.path) && read(tokenKey))) window.location.assign(data.path)
  })
}

// With the account: is it on here, for this player or staff member?
export async function loadPush(who = 'customer') {
  if (role !== who) {
    role = who
    loadedFor = null
    update({ known: false, on: false })
  }
  const token = read(ROLES[role].tokenKey)
  if (!token || loadedFor === token) return
  loadedFor = token
  try {
    const { key } = await call('', 'GET')
    serverKey = key
    const way = key ? currentWay() : null
    const mine = way === 'ask' && Notification.permission === 'granted' ? await subscription() : null
    const saved = mine ? await call('/check', 'POST', { endpoint: mine.endpoint }) : { on: false }
    if (loadedFor !== token) return
    update({ known: true, way, on: saved.on, promos: saved.promos ?? true, off: saved.off || [], quiet: saved.quiet || null, hidden: lineHidden(read(ROLES[role].hiddenKey)), problem: '' })
  } catch {
    if (loadedFor !== token) return
    loadedFor = null
    update({ known: true })
  }
}

const save = (mine, { promos, off, quiet }) => {
  const { keys } = mine.toJSON()
  const choices = role === 'customer' ? { promos } : { off, quiet, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York' }
  return call('', 'PUT', { endpoint: mine.endpoint, p256dh: keys.p256dh, auth: keys.auth, ...choices })
}

export async function turnOnPush() {
  if (state.busy) return
  update({ busy: true, problem: '' })
  try {
    // First, and straight from the tap: an iPhone ignores the question otherwise.
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') { update({ way: currentWay() }); return }
    await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    const registration = await navigator.serviceWorker.ready
    const options = { userVisibleOnly: true, applicationServerKey: keyBytes(serverKey) }
    let mine
    try {
      mine = await registration.pushManager.subscribe(options)
    } catch (error) {
      // An address made with another key (an older server) has to go first.
      const old = await registration.pushManager.getSubscription()
      if (!old) throw error
      await old.unsubscribe()
      mine = await registration.pushManager.subscribe(options)
    }
    await save(mine, state)
    update({ on: true })
  } catch (error) {
    console.error('notifications could not be switched on:', error)
    update({ problem: 'We could not turn on notifications. Please check your connection and try again.' })
  } finally {
    update({ busy: false })
  }
}

export async function turnOffPush() {
  if (state.busy) return
  update({ busy: true, problem: '' })
  try {
    const mine = await subscription()
    if (mine) {
      // A player and a supervisor on the same browser share its address: keep it for the other one.
      const { keep } = await call('/off', 'POST', { endpoint: mine.endpoint })
      if (!keep) await mine.unsubscribe().catch(() => {})
    }
    update({ on: false })
  } catch (error) {
    update({ problem: error.message })
  } finally {
    update({ busy: false })
  }
}

// { promos }, { off } or { quiet }
export async function choosePush(change) {
  if (state.busy) return
  const before = Object.fromEntries(Object.keys(change).map((key) => [key, state[key]]))
  update({ busy: true, problem: '', ...change })
  try {
    const mine = await subscription()
    if (!mine) { update({ on: false }); return }
    await save(mine, state)
  } catch (error) {
    update({ ...before, problem: error.message })
  } finally {
    update({ busy: false })
  }
}

// Signing out: nothing arrives here until the same person signs in again.
export function pausePush() {
  const token = read(ROLES[role].tokenKey)
  loadedFor = null
  const wasOn = state.on
  update({ known: false, on: false })
  if (token && wasOn) subscription().then((mine) => mine && call('/pause', 'POST', { endpoint: mine.endpoint }, token)).catch(() => {})
}

export function hidePushLine() {
  try { window.localStorage.setItem(ROLES[role].hiddenKey, String(Date.now())) } catch { /* private window */ }
  update({ hidden: true })
}
