import { useSyncExternalStore } from 'react'

// The website's LiveChat (livechat.com), opened with our own button so it never covers the
// bottom bar. The ID is the public one from the website's own page, not a secret.
const ORGANIZATION_ID = 'eee841ed-b4d2-4b2f-a0ad-15a53422aaf9'
const SCRIPT_SRC = 'https://cdn.livechatinc.com/tracking.js'
const USED_KEY = 'p4p_livechat_used'
const OPEN_CLASS = 'livechat-open'
const GIVE_UP_MS = 20000

// status: closed, opening, open or error
let state = { status: 'closed', unread: 0 }
const listeners = new Set()
let script = null
let wanted = false
let giveUp = 0

function update(changes) {
  state = { ...state, ...changes }
  document.body.classList.toggle(OPEN_CLASS, state.status === 'open')
  listeners.forEach((listener) => listener())
}

// LiveChat's own install code: calls made before its script has loaded wait in a queue.
function installApi() {
  if (window.LiveChatWidget) return
  const api = { _q: [], _h: null, _v: '2.0' }
  const send = (name) => (...args) => (api._h ? api._h.apply(null, [name, args]) : api._q.push([name, args]))
  for (const name of ['on', 'once', 'off', 'call']) api[name] = send(name)
  api.get = (...args) => {
    if (!api._h) throw new Error("[LiveChatWidget] You can't use getters before load.")
    return send('get')(...args)
  }
  window.LiveChatWidget = api

  api.on('ready', () => api.call(wanted ? 'maximize' : 'hide'))
  api.on('visibility_changed', ({ visibility }) => {
    if (visibility === 'maximized') {
      window.clearTimeout(giveUp)
      // Opened by itself (an earlier chat still open in LiveChat): it waits for our button.
      if (!wanted) return api.call('hide')
      update({ status: 'open', unread: 0 })
    } else {
      // Closed with LiveChat's own button: its small bubble goes too, ours comes back.
      if (visibility === 'minimized' && !(wanted && state.status === 'opening')) api.call('hide')
      if (state.status === 'open') {
        wanted = false
        update({ status: 'closed' })
      }
    }
    return undefined
  })
  api.on('new_event', (event) => {
    if (event?.author?.type === 'agent' && state.status !== 'open') update({ unread: state.unread + 1 })
  })
}

function failed() {
  window.clearTimeout(giveUp)
  script?.remove()
  script = null
  const asked = wanted
  wanted = false
  if (asked) update({ status: 'error' })
}

function load() {
  if (script) return
  window.__lc = window.__lc || {}
  window.__lc.organizationId = ORGANIZATION_ID
  installApi()
  script = document.createElement('script')
  script.async = true
  script.src = SCRIPT_SRC
  script.onerror = failed
  document.head.appendChild(script)
}

export function openLiveChat() {
  if (state.status === 'open' || state.status === 'opening') return
  wanted = true
  update({ status: 'opening' })
  try {
    window.localStorage.setItem(USED_KEY, '1')
  } catch {
    // Private mode: replies then only show once the chat is opened again.
  }
  window.clearTimeout(giveUp)
  giveUp = window.setTimeout(() => {
    wanted = false
    update({ status: 'error' })
  }, GIVE_UP_MS)
  load()
  if (window.LiveChatWidget._h) window.LiveChatWidget.call('maximize')
}

// On pages without the button (staff pages, a game).
export function hideLiveChat() {
  window.clearTimeout(giveUp)
  wanted = false
  if (window.LiveChatWidget?._h) window.LiveChatWidget.call('hide')
  if (state.status !== 'closed') update({ status: 'closed' })
}

// Someone who has chatted before gets a number on the button when a reply comes. Everyone
// else loads nothing from LiveChat until they press the button.
export function listenForReplies() {
  try {
    if (window.localStorage.getItem(USED_KEY)) load()
  } catch {
    // Private mode.
  }
}

export function useLiveChat() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, () => state)
}
