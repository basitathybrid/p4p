import test from 'node:test'
import assert from 'node:assert/strict'
import { featureForPath, isChatLocked, isOn, isPathOn, mayOpenRoomPage } from './roomFeaturePaths.js'

test('every switchable page belongs to its feature, for players, supervisors and staff', () => {
  assert.equal(featureForPath('/customer/missions'), 'daily_missions')
  assert.equal(featureForPath('/basic-user/missions/'), 'daily_missions')
  assert.equal(featureForPath('/supervisor/game-credit?tab=requests'), 'game_credit')
  assert.equal(featureForPath('/basic-user/game-credit-configuration'), 'game_credit')
  assert.equal(featureForPath('/customer/request-account'), 'game_accounts')
  assert.equal(featureForPath('/supervisor/game-accounts'), 'game_accounts')
  assert.equal(featureForPath('/supervisor/birthday-freeplay'), 'birthday_freeplay')
  assert.equal(featureForPath('/customer/feed/12'), 'community_feed')
  assert.equal(featureForPath('/supervisor/lounge-reports'), 'game_lounge')
  assert.equal(featureForPath('/customer/chat'), 'support_chat')
  assert.equal(featureForPath('/supervisor/cashback?tab=settings'), 'cashback')
})

test('pages outside any feature are always shown', () => {
  for (const path of ['/customer', '/customer/transactions', '/customer/games/golden-dragon', '/supervisor/features', '/customer/feeds-elsewhere', '/supervisor/settings']) {
    assert.equal(featureForPath(path), null, path)
    assert.equal(isPathOn({ community_feed: false, support_chat: false }, path), true)
  }
})

test('the ID check opens in every game room, but without Birthday Rewards nothing leads to that page', () => {
  const off = { birthday_freeplay: false, daily_missions: false }
  assert.equal(isPathOn(off, '/customer/birthday'), false)
  assert.equal(mayOpenRoomPage(off, '/customer/birthday'), true)
  assert.equal(mayOpenRoomPage(off, '/supervisor/birthday-freeplay'), false)
  assert.equal(mayOpenRoomPage(off, '/customer/missions'), false)
  assert.equal(isPathOn(off, '/supervisor/id-verifications'), true)
})

test('our own chat is only locked once the server says LiveChat is on', () => {
  assert.equal(isChatLocked({}), false)
  assert.equal(isChatLocked(undefined), false)
  assert.equal(isChatLocked({ live_chat: false }), false)
  assert.equal(isChatLocked({ live_chat: true }), true)
})

test('a feature counts as on until the server says it is off', () => {
  assert.equal(isOn({}, 'daily_missions'), true)
  assert.equal(isOn(undefined, 'daily_missions'), true)
  assert.equal(isOn({ daily_missions: false }, 'daily_missions'), false)
  assert.equal(isPathOn({ daily_missions: false }, '/customer/missions'), false)
  assert.equal(isPathOn({ daily_missions: false }, '/customer/game-credit'), true)
})
