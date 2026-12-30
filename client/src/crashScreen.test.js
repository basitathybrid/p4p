import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const code = [...html.matchAll(/<script>([\s\S]+?)<\/script>/g)].map((found) => found[1]).find((text) => text.includes('p4pOops'))

function open({ path = '/customer', children = 0 } = {}) {
  const page = { sent: [], timers: [], heard: {}, root: { childElementCount: children, innerHTML: '' } }
  const kept = new Map()
  const window = { __APP_CONFIG__: { API_URL: 'https://api.example.test/api/' }, addEventListener: (name, run) => { page.heard[name] = run } }
  const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) }
  const document = { getElementById: () => page.root, querySelector: () => null }
  const fetch = (url, options) => { page.sent.push([url, JSON.parse(options.body)]); return Promise.resolve({ status: 204 }) }
  new Function('window', 'document', 'location', 'localStorage', 'fetch', 'setTimeout', code)(window, document, { pathname: path }, storage, fetch, (run) => page.timers.push(run))
  return Object.assign(page, { oops: window.p4pOops })
}

test('an app that does not load shows Reload and says so once', () => {
  const page = open({ path: '/supervisor/chat' })
  const event = { target: { tagName: 'SCRIPT', src: 'https://app.example.test/assets/index-a.js' } }
  page.heard.error(event)
  page.heard.error(event)
  assert.match(page.root.innerHTML, /could not load[\s\S]+Reload<\/button><a href="\/supervisor">/)
  assert.deepEqual(page.sent.map(([url, body]) => [url, body.kind, body.page]), [['https://api.example.test/api/crash-reports', 'not-loaded', '/supervisor/chat']])
})

test('an app that is on the screen is never covered', () => {
  const page = open({ children: 1 })
  page.timers.forEach((run) => run())
  page.heard.error({ target: { tagName: 'SCRIPT', src: 'https://app.example.test/assets/late.js' } })
  assert.equal(page.root.innerHTML, '')
  assert.equal(page.sent.length, 0)
})
