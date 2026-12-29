// Google Analytics 4 for the player side of the app.
//
// Off unless the server's app-config.js has GA_MEASUREMENT_ID (e.g. 'G-AB12CD34EF'), so
// devapp and live can each use their own property, or none. Only the public pages and
// the customer portal are counted: supervisor and staff screens never are.
// Nothing personal is sent: no phone numbers, names or player IDs, and no query strings
// (links can carry codes), only the page path with any record IDs replaced.

const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/

// Pages that are counted. Everything else (supervisor, staff, their login pages) is not.
const TRACKED_PREFIXES = ['/customer', '/login', '/signup', '/join']

export function readMeasurementId(appConfig) {
  const id = String(appConfig?.GA_MEASUREMENT_ID || '').trim().toUpperCase()
  return MEASUREMENT_ID_PATTERN.test(id) ? id : ''
}

export function isTrackedPath(pathname) {
  // The home page's old addresses only lead to '/', so they are not counted twice.
  const path = String(pathname || '').toLowerCase().replace(/\/+$/, '') || '/'
  return path === '/' || TRACKED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
}

// The path as Google sees it: lower case, no trailing slash, record IDs replaced.
export function cleanPath(pathname) {
  let path = String(pathname || '/').split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '') || '/'
  path = path.replace(/^\/customer\/feed\/(?!new$)[^/]+$/, '/customer/feed/post')
  // Any other long number or ID-looking segment, in case a new page puts one in the address.
  path = path.split('/').map((part) => (/^\d{4,}$/.test(part) || /^[0-9a-f-]{16,}$/.test(part) ? 'id' : part)).join('/')
  return path
}

let measurementId = ''
let started = false
let loaded = false
let currentPath = ''

function gtag() {
  // gtag.js reads the arguments object itself, so this must not be an arrow function.
  // eslint-disable-next-line prefer-rest-params
  window.dataLayer.push(arguments)
}

// Called once when the app starts: reads the ID. Google's script is only fetched
// the first time a counted page opens, so staff who never open one never load it.
export function initAnalytics() {
  if (started || typeof window === 'undefined') return Boolean(measurementId)
  started = true
  measurementId = readMeasurementId(window.__APP_CONFIG__)
  return Boolean(measurementId)
}

function load() {
  if (loaded) return
  loaded = true
  window.dataLayer = window.dataLayer || []
  window.gtag = gtag
  gtag('js', new Date())
  gtag('config', measurementId, {
    send_page_view: false, // sent by trackPageView, for every screen change
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  })
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`
  document.head.appendChild(script)
}

function pageFields() {
  return {
    page_location: `${window.location.origin}${currentPath}`,
    page_path: currentPath,
  }
}

// Google's own switch: while it is true, gtag sends nothing at all, including the
// automatic "enhanced measurement" events, so supervisor and staff screens stay out.
function setSending(on) {
  window[`ga-disable-${measurementId}`] = !on
}

export function trackPageView(pathname) {
  if (!measurementId) return
  if (!isTrackedPath(pathname)) {
    currentPath = ''
    if (loaded) setSending(false)
    return
  }
  const path = cleanPath(pathname)
  if (path === currentPath) return
  currentPath = path
  setSending(true)
  load()
  // Any automatic event Google sends from here on reports the clean address too.
  gtag('set', pageFields())
  gtag('event', 'page_view', { ...pageFields(), page_title: document.title })
}

// Named player actions, e.g. trackEvent('claim_game_credit', { credit_amount: 20 }).
// Only sent from counted pages; keep params to plain, non-personal values.
export function trackEvent(name, params = {}) {
  if (!measurementId || !currentPath) return
  gtag('event', name, { ...params, ...pageFields() })
}
