// "Add to Home Screen". Android and computers let us open their own install question; an iPhone
// or iPad lets no website do that, so there the player gets a short guide.

export const HIDE_DAYS = 30
const HIDDEN_KEY = 'p4p_install_hidden_at'
const INSTALLED_KEY = 'p4p_installed'

// How the app can be added on this device:
// 'prompt' (the browser asks), 'ios' / 'ios-chrome' / 'android' (a guide), 'inapp' (opened inside
// Facebook and the like: open it in the real browser first), or null (added already, or no way).
export function installWay({ userAgent = '', touchPoints = 0, standalone = false, hasPrompt = false, installed = false }) {
  if (standalone) return null
  if (hasPrompt) return 'prompt'
  // An iPad says it is a Mac, but no Mac has a touch screen.
  const apple = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)
  const android = /Android/.test(userAgent)
  if (!apple && !android) return null
  if (/FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|TikTok|musical_ly|BytedanceWebview|Snapchat|; wv\)/i.test(userAgent)) return 'inapp'
  if (apple) return /CriOS|FxiOS|EdgiOS/.test(userAgent) ? 'ios-chrome' : 'ios'
  return installed ? null : 'android'
}

// The line on the home page stays away for a month after its X.
export function lineHidden(hiddenAt, now = Date.now()) {
  const at = Number(hiddenAt)
  return at > 0 && now - at < HIDE_DAYS * 24 * 60 * 60 * 1000
}

const read = (key) => { try { return window.localStorage.getItem(key) } catch { return null } }
const write = (key, value) => {
  try { value === null ? window.localStorage.removeItem(key) : window.localStorage.setItem(key, value) } catch { /* private window */ }
}

let prompt = null
let state = { way: null, hidden: false, computer: false, guide: null }
const listeners = new Set()

const isStandalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches

function update(change = {}) {
  const { userAgent, maxTouchPoints } = window.navigator
  state = {
    ...state,
    way: installWay({ userAgent, touchPoints: maxTouchPoints, standalone: isStandalone(), hasPrompt: Boolean(prompt), installed: read(INSTALLED_KEY) === '1' }),
    hidden: lineHidden(read(HIDDEN_KEY)),
    computer: !/iPhone|iPad|iPod|Android/.test(userAgent) && !(maxTouchPoints > 1 && /Macintosh/.test(userAgent)),
    ...change,
  }
  listeners.forEach((listener) => listener())
}

// Called once, before the page is drawn: the browser offers its install question only once, early.
export function watchInstall() {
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
