import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import test from 'node:test'
import { bigEmojis, MOVING, movingFile, movingPlace, withEmoji } from './movingEmojis.js'

test('a message of one to three emojis is shown big', () => {
  assert.deepEqual(bigEmojis('🔥'), ['🔥'])
  assert.deepEqual(bigEmojis(' ❤️ 😂\n👍🏽 '), ['❤️', '😂', '👍🏽'])
  assert.deepEqual(bigEmojis('👨‍👩‍👧🇺🇸'), ['👨‍👩‍👧', '🇺🇸'])
  for (const text of ['', null, 'ok 👍', '5', '123', '#', '🔥🔥🔥🔥', 'hello']) assert.equal(bigEmojis(text), null, String(text))
})

test('every moving emoji has its own picture', () => {
  const files = readdirSync(new URL('./assets/emojis/moving', import.meta.url)).filter((name) => name.endsWith('.png')).sort()
  assert.deepEqual(MOVING.map((_, place) => `${movingFile(place)}.png`).sort(), files)
  assert.equal(new Set(MOVING).size, MOVING.length)
  assert.equal(movingPlace('❤'), movingPlace('❤️'))
  assert.equal(movingPlace('👍🏽'), MOVING.indexOf('👍'))
  assert.equal(movingPlace('🧀'), -1)
})

test('an emoji goes in where the writer stands', () => {
  assert.deepEqual(withEmoji('ab', '🔥', 1), { text: 'a🔥b', at: 3 })
  assert.deepEqual(withEmoji('abc', '🔥', 0, 2), { text: '🔥c', at: 2 })
  assert.deepEqual(withEmoji('', '❤️'), { text: '❤️', at: 2 })
})
