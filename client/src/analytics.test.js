import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanPath, isTrackedPath, readMeasurementId } from './analytics.js'

test('the measurement ID must look like a GA4 ID, or analytics stays off', () => {
  assert.equal(readMeasurementId({ GA_MEASUREMENT_ID: 'G-AB12CD34EF' }), 'G-AB12CD34EF')
  assert.equal(readMeasurementId({ GA_MEASUREMENT_ID: ' g-ab12cd34ef ' }), 'G-AB12CD34EF')
  for (const value of [undefined, '', 'UA-12345-1', 'G-', 'G-AB12"><script>', 'GTM-ABC123']) {
    assert.equal(readMeasurementId({ GA_MEASUREMENT_ID: value }), '', String(value))
  }
  assert.equal(readMeasurementId(undefined), '')
})

test('only the public pages and the customer portal are counted', () => {
  for (const path of ['/FreeplayKingz', '/login', '/signup', '/customer', '/customer/', '/customer/games/golden-dragon']) {
    assert.equal(isTrackedPath(path), true, path)
  }
  for (const path of ['/', '/home', '/supervisor', '/supervisor/customers', '/supervisorlogin', '/basic-user', '/basicuserlogin', '/customers', '/loginx']) {
    assert.equal(isTrackedPath(path), false, path)
  }
})

test('paths sent to Google carry no record IDs or query strings', () => {
  assert.equal(cleanPath('/customer/feed/123'), '/customer/feed/post')
  assert.equal(cleanPath('/customer/feed/new'), '/customer/feed/new')
  assert.equal(cleanPath('/Customer/Games/Golden-Dragon/'), '/customer/games/golden-dragon')
  assert.equal(cleanPath('/signup?ref=15550000002#x'), '/signup')
  assert.equal(cleanPath('/customer/x/15550000002'), '/customer/x/id')
  assert.equal(cleanPath('/customer/x/3f2a9c4e-1b2d-4e5f-8a9b-0c1d2e3f4a5b'), '/customer/x/id')
})

// A tiny stand-in for the browser, to see what would reach Google.
function fakeBrowser(appConfig) {
  const appended = []
  globalThis.window = { __APP_CONFIG__: appConfig, location: { origin: 'https://play4perks.com' } }
  globalThis.document = { title: 'Play4Perks', head: { appendChild: (node) => appended.push(node) }, createElement: () => ({}) }
  return {
    appended,
    sent: () => (window.dataLayer || []).map((args) => Array.from(args)),
  }
}

test('with no ID nothing loads and nothing is sent', async () => {
  const browser = fakeBrowser({ API_URL: '/api/' })
  const analytics = await import('./analytics.js?no-id')
  assert.equal(analytics.initAnalytics(), false)
  analytics.trackPageView('/customer')
  analytics.trackEvent('login', { method: 'phone' })
  assert.equal(browser.appended.length, 0)
  assert.equal(window.dataLayer, undefined)
})

test('with an ID: Google loads on the first player page, staff pages switch sending off', async () => {
  const browser = fakeBrowser({ GA_MEASUREMENT_ID: 'G-TEST1234' })
  const analytics = await import('./analytics.js?with-id')
  assert.equal(analytics.initAnalytics(), true)

  analytics.trackPageView('/supervisor/customers')
  assert.equal(browser.appended.length, 0, 'a supervisor page does not load Google')

  analytics.trackPageView('/customer/feed/77')
  assert.equal(browser.appended.length, 1)
  assert.match(browser.appended[0].src, /googletagmanager\.com\/gtag\/js\?id=G-TEST1234$/)
  assert.equal(window['ga-disable-G-TEST1234'], false)

  const config = browser.sent().find((args) => args[0] === 'config')
  assert.equal(config[2].send_page_view, false)
  assert.equal(config[2].allow_google_signals, false)

  const view = browser.sent().find((args) => args[0] === 'event' && args[1] === 'page_view')
  assert.equal(view[2].page_location, 'https://play4perks.com/customer/feed/post')

  analytics.trackPageView('/customer/feed/77')
  assert.equal(browser.sent().filter((args) => args[1] === 'page_view').length, 1, 'the same screen is not counted twice')

  analytics.trackEvent('claim_game_credit', { credit_amount: 20 })
  const claim = browser.sent().find((args) => args[1] === 'claim_game_credit')
  assert.equal(claim[2].credit_amount, 20)
  assert.equal(claim[2].page_path, '/customer/feed/post')

  analytics.trackPageView('/supervisor')
  assert.equal(window['ga-disable-G-TEST1234'], true, 'Google is told to send nothing on staff pages')
  const before = browser.sent().length
  analytics.trackEvent('login', { method: 'phone' })
  assert.equal(browser.sent().length, before, 'no events from staff pages')
})
