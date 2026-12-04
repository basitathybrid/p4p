import test from 'node:test'
import assert from 'node:assert/strict'
import { HOME_PATH, isHomePath } from './routes.js'

test('home routes include the canonical path and legacy redirects', () => {
  assert.equal(HOME_PATH, '/FreeplayKingz')
  for (const path of ['/', '/home', '/home/', '/FreeplayKingz', '/freeplaykingz/']) {
    assert.equal(isHomePath(path), true, path)
  }
  for (const path of ['/login', '/FreeplayKingz/chat', '/homepage']) {
    assert.equal(isHomePath(path), false, path)
  }
})
