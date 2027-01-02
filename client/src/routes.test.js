import test from 'node:test'
import assert from 'node:assert/strict'
import { disabledRedirect, HOME_PATH, isFullScreenPage, isHomePath, waitingRedirect } from './routes.js'

test('home routes include the main address and the old ones', () => {
  assert.equal(HOME_PATH, '/')
  for (const path of ['/', '/home', '/home/', '/FreeplayKingz', '/freeplaykingz/']) {
    assert.equal(isHomePath(path), true, path)
  }
  for (const path of ['/login', '/FreeplayKingz/chat', '/homepage']) {
    assert.equal(isHomePath(path), false, path)
  }
})

test('only the room choice and an open game fill the screen without the header', () => {
  for (const path of ['/customer/choose-room', '/customer/games/golden-dragon', '/customer/games/golden-dragon/', '/customer/games/knockout-kang']) {
    assert.equal(isFullScreenPage(path), true, path)
  }
  for (const path of ['/customer', '/customer/games', '/customer/games/', '/customer/join-room', '/supervisor/games', '/supervisor']) {
    assert.equal(isFullScreenPage(path), false, path)
  }
})

test('a player waiting for approval only gets the waiting page, the game account request and their game rooms', () => {
  for (const path of ['/customer', '/customer/games', '/customer/games/golden-dragon', '/customer/chat', '/customer/settings/']) assert.equal(waitingRedirect(path, true), '/customer/waiting', path)
  for (const path of ['/customer/waiting', '/customer/waiting/', '/customer/choose-room', '/customer/join-room', '/customer/request-account', '/customer/game-logins']) assert.equal(waitingRedirect(path, true), null, path)
  for (const path of ['/customer', '/customer/games', '/customer/join-room']) assert.equal(waitingRedirect(path, false), null, path)
  assert.equal(waitingRedirect('/customer/waiting', false), '/customer')
})

test('a disabled account keeps its Home, the messenger, claiming points and the list of game rooms', () => {
  for (const path of ['/customer', '/customer/', '/customer/choose-room', '/customer/join-room', '/customer/game-logins', '/customer/game-credit', '/customer/game-credit/']) assert.equal(disabledRedirect(path), null, path)
  for (const path of ['/customer/games', '/customer/games/knockout-kang', '/customer/settings', '/customer/waiting', '/customer/cashback']) assert.equal(disabledRedirect(path), '/customer', path)
  assert.equal(disabledRedirect('/customer/chat'), '/customer?chat=1')
})
