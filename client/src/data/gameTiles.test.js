import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

// Read as text: the module asks Vite for the pictures.
const source = readFileSync(new URL('./gameTiles.js', import.meta.url), 'utf8')
const games = [...source.matchAll(/\{ id: '([^']+)', name: '[^']+'(?:, play: '([^']+)')?/g)].map(([, id, play]) => ({ id, play }))

test('Knockout Kang is in the free games, and every game that can be played has its files', () => {
  assert.ok(games.some(({ id, play }) => id === 'knockout-kang' && play))
  for (const { play } of games.filter((game) => game.play)) {
    assert.ok(existsSync(new URL(`../../public${play}`, import.meta.url)), play)
  }
})

test('every free game has a large and a small tile picture', () => {
  for (const { id } of games) for (const folder of ['', 'small/']) {
    assert.ok(existsSync(new URL(`../assets/games/tiles/${folder}${id}.jpg`, import.meta.url)), folder + id)
  }
})
