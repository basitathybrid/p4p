import test from 'node:test'
import assert from 'node:assert/strict'
import { HOME_PATH, isFullScreenPage, isHomePath } from './routes.js'

test('home routes include the canonical path and legacy redirects', () => {
  assert.equal(HOME_PATH, '/FreeplayKingz')
  for (const path of ['/', '/home', '/home/', '/FreeplayKingz', '/freeplaykingz/']) {
    assert.equal(isHomePath(path), true, path)
  }
  for (const path of ['/login', '/FreeplayKingz/chat', '/homepage']) {
    assert.equal(isHomePath(path), false, path)
  }
})

test('only the room choice and an open game fill the screen without the header', () => {
  for (const path of ['/customer/choose-room', '/customer/games/golden-dragon', '/customer/games/golden-dragon/']) {
    assert.equal(isFullScreenPage(path), true, path)
  }
  for (const path of ['/customer', '/customer/games', '/customer/games/', '/customer/join-room', '/supervisor/games', '/supervisor']) {
    assert.equal(isFullScreenPage(path), false, path)
  }
})
