// "Add to Home Screen". Android and computers let us open their own install question; an iPhone
// or iPad lets no website do that, so there the player gets a short guide.

export const HIDE_DAYS = 30
const HIDDEN_KEY = 'p4p_install_hidden_at'
const INSTALLED_KEY = 'p4p_installed'
const SIGNED_IN_KEY = 'p4p_signed_in_at'

// 'iphone', 'ipad', 'android', or null for a computer.
export function deviceOf({ userAgent = '', touchPoints = 0 }) {
  if (/iPhone|iPod/.test(userAgent)) return 'iphone'
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'ipad'
  return /Android/.test(userAgent) ? 'android' : null
}

// How the app can be added on this device:
// 'prompt' (the browser asks), 'ios' (Safari) / 'ios-chrome' / 'ios-other' / 'android-chrome' /
// 'android' (that browser's own guide), 'inapp' (opened inside
// Facebook and the like: open it in the real browser first), or null (added already, or no way).
// A browser that offers to install it knows best: then it is not on this device.
export function installWay({ userAgent = '', touchPoints = 0, standalone = false, hasPrompt = false, installed = false }) {
  if (standalone) return null
  if (hasPrompt) return 'prompt'
  const device = deviceOf({ userAgent, touchPoints })
  if (!device || installed) return null
  if (/FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|TikTok|musical_ly|BytedanceWebview|Snapchat|; wv\)/i.test(userAgent)) return 'inapp'
  if (device !== 'android') {
    if (/CriOS/.test(userAgent)) return 'ios-chrome'
    return /FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|Brave|GSA\//.test(userAgent) ? 'ios-other' : 'ios'
  }
  return /Chrome\//.test(userAgent) && !/SamsungBrowser|EdgA|OPR|DuckDuckGo|Firefox/.test(userAgent) ? 'android-chrome' : 'android'
}

// The line on the home page stays away for a month after its X.
export function lineHidden(hiddenAt, now = Date.now()) {
  const at = Number(hiddenAt)
  return at > 0 && now - at < HIDE_DAYS * 24 * 60 * 60 * 1000
}

// Whether the icon is still there, as far as anyone can know: a phone never tells a website that it was
// deleted. It counts while the app was opened from it in the last days, and not from before this
// browser signed in: who signs in here again may well have deleted it.
// secondsAgo: since it was last opened from the icon; signedInAt: this browser's last sign-in, or 0.
export const TRUST_DAYS = 3
export function iconCounts({ secondsAgo, signedInAt = 0 }, now = Date.now()) {
  if (!Number.isFinite(secondsAgo)) return false
  return secondsAgo < TRUST_DAYS * 86400 && now - secondsAgo * 1000 >= Number(signedInAt || 0)
}

const read = (key) => { try { return window.localStorage.getItem(key) } catch { return null } }
const write = (key, value) => {
  try { value === null ? window.localStorage.removeItem(key) : window.localStorage.setItem(key, value) } catch { /* private window */ }
}

let prompt = null
let homeScreenUrl = ''
let onAccount = null // the devices the player's account has had it on; null until it is loaded
let openedAt = {} // and when it was last opened from the icon there
// known: the account is loaded. added: it is on this device. onPhone: on a phone or tablet of this player.
let state = { known: false, way: null, added: false, onPhone: false, hidden: false, computer: false, guide: null }
const listeners = new Set()

const isStandalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches

function update(change = {}) {
  const { userAgent, maxTouchPoints } = window.navigator
  const device = deviceOf({ userAgent, touchPoints: maxTouchPoints })
  // Until the account is loaded it counts as added, so the line never shows and then goes away.
  const here = Boolean(device && onAccount?.includes(device) && iconCounts({ secondsAgo: (Date.now() - openedAt[device]) / 1000, signedInAt: read(SIGNED_IN_KEY) }))
    // Only Android's browsers take this back when it is deleted.
    || (read(INSTALLED_KEY) === '1' && !['iphone', 'ipad'].includes(device))
  const installed = !onAccount || here
  state = {
    ...state,
    known: Boolean(onAccount),
    added: isStandalone() || here,
    onPhone: Boolean(onAccount?.length),
    way: installWay({ userAgent, touchPoints: maxTouchPoints, standalone: isStandalone(), hasPrompt: Boolean(prompt), installed }),
    hidden: lineHidden(read(HIDDEN_KEY)),
    computer: !device,
    ...change,
  }
  listeners.forEach((listener) => listener())
}

// Called once, before the page is drawn: the browser offers its install question only once, early.
export function watchInstall(url) {
  homeScreenUrl = url
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault() // ours is the only button
    prompt = event
    write(INSTALLED_KEY, null) // offered again, so it is not on the device (any more)
    update()
  })
  window.addEventListener('appinstalled', () => {
    prompt = null
    write(INSTALLED_KEY, '1')
    update({ guide: null })
  })
  update()
}

export const installStore = {
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  get: () => state,
}

export function hideInstallLine() {
  write(HIDDEN_KEY, String(Date.now()))
  update()
}

// Safari does not tell a website that its icon was added. So the account remembers it: once the
// player opens the app from the icon, or says so in the guide.
function tellAccount() {
  const token = read('p4p_customer_token')
  const { userAgent, maxTouchPoints } = window.navigator
  const device = deviceOf({ userAgent, touchPoints: maxTouchPoints })
  if (!token || !device || Date.now() - openedAt[device] < 60 * 60 * 1000) return
  onAccount = [...new Set([...(onAccount || []), device])]
  openedAt[device] = Date.now()
  fetch(homeScreenUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ device }),
  }).catch(() => { /* told again the next time it is opened */ })
}

// Signed out: the next player on this device may be somebody else.
export function installForget() {
  onAccount = null
  openedAt = {}
  update({ guide: null })
}

// With every load of the player's account: its devices, and how many seconds ago each was opened from the icon.
export function installKnown(devices, opened = {}) {
  onAccount = Array.isArray(devices) ? devices : []
  openedAt = Object.fromEntries(onAccount.map((device) => [device, Date.now() - Number(opened?.[device] || 0) * 1000]))
  if (isStandalone()) tellAccount()
  update()
}

// A new sign-in in the browser asks again; opening the app from its icon settles it.
export function signedInHere() {
  if (isStandalone()) return
  write(SIGNED_IN_KEY, String(Date.now()))
  write(INSTALLED_KEY, null)
  update()
}

export function sayInstalled() {
  write(INSTALLED_KEY, '1')
  write(SIGNED_IN_KEY, null)
  openedAt = {}
  tellAccount()
  update()
}

// The icon that opens the pages it was added from (index.html chooses the same for the first page).
export const manifestFor = (path) => (/^\/supervisor/i.test(path) ? '/manifest-staff.json' : /^\/basic-?user/i.test(path) ? '/manifest-basic.json' : '/manifest.json')

// From a player's page to a staff member's, or back: the other icon.
// An iPhone keeps what it read while the page loaded, so there the page loads once more.
export function matchHomeScreenIcon(href) {
  const link = document.querySelector('link[rel="manifest"]')
  if (!link || link.getAttribute('href') === href) return
  const { userAgent, maxTouchPoints } = window.navigator
  if (['iphone', 'ipad'].includes(deviceOf({ userAgent, touchPoints: maxTouchPoints }))) {
    if (!isStandalone()) window.location.reload()
    return
  }
  link.setAttribute('href', href)
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', href === '/manifest.json' ? 'Play4Perks' : 'P4P Staff')
}

// For staff, whose account keeps no list of devices: the guide, whatever is known here.
export function openInstallGuide() {
  const { userAgent, maxTouchPoints } = window.navigator
  update({ guide: installWay({ userAgent, touchPoints: maxTouchPoints, standalone: isStandalone() }) })
}

export const closeInstallGuide = () => update({ guide: null })

export async function startInstall() {
  if (!prompt) { update({ guide: state.way }); return }
  const asked = prompt
  prompt = null // it can be used only once
  try {
    await asked.prompt()
    await asked.userChoice
  } catch {
    // The browser would not ask: the guide (on phones) takes over at the next tap.
  }
  update()
}
