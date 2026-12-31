import test from 'node:test'
import assert from 'node:assert/strict'
import { inboxTime, markWords } from './chatSearch.js'

test('times in the list are short', () => {
  assert.deepEqual(['10:19 AM ET', 'Yesterday, 9:00 PM ET', 'Dec 28, 9:00 PM ET'].map(inboxTime), ['10:19 AM', 'Yesterday', 'Dec 28'])
})

test('the searched words are marked, whatever they contain', () => {
  const hits = (text, search) => markWords(text, search).filter((part) => part.hit).map((part) => part.text)
  assert.deepEqual(hits('Where is my BONUS?', 'bonus where'), ['Where', 'BONUS'])
  assert.deepEqual(hits('I got 100% (yes)', '100% (yes'), ['100%', '(yes'])
  assert.deepEqual(hits('nothing here', 'bonus'), [])
  assert.equal(markWords('Hello there', 'there').map((part) => part.text).join(''), 'Hello there')
})

test('a long message starts near the word', () => {
  const parts = markWords(`${'word '.repeat(60)}bonus at the end`, 'bonus')
  assert.ok(parts[0].text.startsWith('…') && parts.some((part) => part.hit && part.text === 'bonus'))
  assert.ok(parts[0].text.length < 45)
})
