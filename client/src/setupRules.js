// "Get the best experience!" (SetupPopup.jsx): what is left to do on this device, and when to ask.

// It comes back with every sign-in and every time the app is opened; in an app that stays open, after this long.
const AGAIN_MS = 4 * 60 * 60 * 1000

// install and push are what installApp.js and pushApp.js know. Each part becomes 'todo', 'done' or null (not
// possible here). Notifications can also be 'blocked' (only the phone's own settings help), 'later' (an iPhone
// needs the Home Screen first) or 'icon' (it is added: open it from there).
export function setupPlan(install, push) {
  const home = install.way ? 'todo' : install.added ? 'done' : null
  const bell = push.way === 'ask' ? (push.on ? 'done' : 'todo')
    : push.way === 'blocked' ? 'blocked'
      : ['install', 'inapp'].includes(push.way) ? (home === 'todo' ? 'later' : 'icon') : null
  // Somebody who has it on their phone is not asked again on a computer.
  const elsewhere = install.computer && install.onPhone
  return { ready: install.known && push.known, home, bell, show: install.known && push.known && !elsewhere && (home === 'todo' || bell === 'todo' || bell === 'blocked') }
}

const tail = (token) => String(token || '').slice(-24)

export const shownMark = (token, now = Date.now()) => `${tail(token)}|${now}`

export function isDue(mark, token, now = Date.now()) {
  const [whose, at] = String(mark || '').split('|')
  return !at || whose !== tail(token) || now - Number(at) >= AGAIN_MS
}

// ---------- One pop-up at a time ----------
// The Daily Spin wheel, which also opens by itself, waits until this one is closed or not needed.

let clear = false
const listeners = new Set()

export const setupGate = {
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  isClear: () => clear,
  set(next) {
    if (clear === next) return
    clear = next
    listeners.forEach((listener) => listener())
  },
}
