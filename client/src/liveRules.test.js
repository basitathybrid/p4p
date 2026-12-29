import assert from 'node:assert/strict'
import test from 'node:test'
import { isNewVersion, mayReload, versionOf } from './liveRules.js'

const page = (js, css) => `<link rel="icon" href="/favicon.png?v=2"><script type="module" crossorigin src="/assets/index-${js}.js"></script><link rel="stylesheet" crossorigin href="/assets/index-${css}.css"><link rel="modulepreload" href="/assets/index-other.js">`

test('a version is known by the files it starts with, also when only its look changed', () => {
  const running = versionOf(page('A1_x-', 'B1'))
  assert.deepEqual(running, ['/assets/index-A1_x-.js', '/assets/index-B1.css'])
  assert.equal(isNewVersion(running, versionOf(page('A1_x-', 'B1'))), false)
  assert.equal(isNewVersion(running, versionOf(page('A2', 'B1'))), true)
  assert.equal(isNewVersion(running, versionOf(page('A1_x-', 'B2'))), true)
  assert.equal(isNewVersion(running, versionOf('<h1>Service unavailable</h1>')), false)
  assert.deepEqual(versionOf('<script type="module" src="/src/main.jsx"></script>'), [])
})

test('nobody loses what they are typing', () => {
  const at = (changes) => mayReload({ reason: 'back', busy: false, idleMs: 0, seenMs: 0, wait: 30000, ...changes })
  assert.equal(at(), true)
  assert.equal(at({ reason: 'page' }), true)
  assert.equal(at({ busy: true }), false)
  assert.equal(at({ reason: 'idle', idleMs: 59000, seenMs: 60000 }), false)
  assert.equal(at({ reason: 'idle', idleMs: 61000, seenMs: 10000 }), false)
  assert.equal(at({ reason: 'idle', idleMs: 61000, seenMs: 31000 }), true)
  assert.equal(at({ reason: 'idle', idleMs: 61000, seenMs: 31000, busy: true }), false)
})
