import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const form = readFileSync(new URL('./components/feed/Feed.jsx', import.meta.url), 'utf8').split('export function PostComposer')[1].split('// Infinite list helper')[0]

test('the New post form is compact: one line with the picture button inside the box', () => {
  const box = form.split('className="feed-composer-box"')[1].split('{pictures.length > 0 &&')[0]
  assert.match(box, /rows=\{1\}/)
  assert.match(box, /className="feed-composer-add" aria-label="Add pictures"/)
  assert.match(box, /type="file"/)
})
