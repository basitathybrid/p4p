import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

// Read as text: the module asks Vite for the pictures.
const source = readFileSync(new URL('./gameTiles.js', import.meta.url), 'utf8')
const games = [...source.matchAll(/\{ id: '([^']+)', name: '[^']+'(?:, play: '([^']+)')?/g)].map(([, id, play]) => ({ id, play }))

test('Knockout Kang, Gorilla Smash, Perk Pop and Stella’s Magic Rose are in the free games, and every game that can be played has its files', () => {
  for (const name of ['knockout-kang', 'gorilla-smash', 'perk-pop', 'stellas-magic-rose']) assert.ok(games.some(({ id, play }) => id === name && play), name)
  for (const { play } of games.filter((game) => game.play)) {
    assert.ok(existsSync(new URL(`../../public${play}`, import.meta.url)), play)
  }
})

test('the locked tiles have their pictures and give away no name of a coming game', () => {
  const locked = [...source.match(/LOCKED_GAMES = \[(.*)\]/)[1].matchAll(/'([^']+)'/g)].map(([, id]) => id)
  assert.equal(locked.length, 4)
  for (const id of locked) {
    assert.match(id, /^soon-\d$/)
    for (const folder of ['', 'small/']) assert.ok(existsSync(new URL(`../assets/games/tiles/${folder}${id}.jpg`, import.meta.url)), folder + id)
  }
  assert.doesNotMatch(source, /kingz.run|dragon.flight|bandit|rhino/i)
})

test('every free game has a large and a small tile picture', () => {
  for (const { id } of games) for (const folder of ['', 'small/']) {
    assert.ok(existsSync(new URL(`../assets/games/tiles/${folder}${id}.jpg`, import.meta.url)), folder + id)
  }
})
