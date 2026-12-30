import test from 'node:test'
import assert from 'node:assert/strict'
import { orderGames } from './gameOrder.js'
import { isPlayerHome, showsPageBanner } from './bannerPages.js'

const games = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
const ids = (order) => orderGames(games, order).map((game) => game.id).join('')

test('games follow the order the owner chose', () => {
  assert.equal(ids([]), 'abcd')
  assert.equal(ids(null), 'abcd')
  assert.equal(ids(['d', 'c', 'b', 'a']), 'dcba')
  assert.equal(ids(['c', 'gone', 'a']), 'cabd', 'new games come last and unknown names are skipped')
  assert.equal(games.map((game) => game.id).join(''), 'abcd', 'the list itself is not changed')
})

test('the banner is on every player page except the chat, the profile, Add Gameroom and Birthday Rewards', () => {
  for (const path of ['/customer/missions', '/customer/feed/12', '/customer/settings', '/customer/tiers/']) assert.equal(showsPageBanner(path), true, path)
  for (const path of ['/customer/games', '/customer/chat', '/customer/join-room', '/customer/birthday', '/customer/profile', '/customer/profile/', '/customer', '/supervisor/banners', '/basic-user']) assert.equal(showsPageBanner(path), false, path)
})

test('the home page is known by its address, and only that one', () => {
  for (const path of ['/customer', '/customer/', '/Customer']) assert.equal(isPlayerHome(path), true, path)
  for (const path of ['/customer/games', '/customer/chat', '/supervisor', '', null]) assert.equal(isPlayerHome(path), false, String(path))
})
