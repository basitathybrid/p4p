import test from 'node:test'
import assert from 'node:assert/strict'
import { newestUnread } from './liveliness.js'

test('the bell looks at the newest message that is not read', () => {
  assert.equal(newestUnread([]), 0)
  assert.equal(newestUnread([{ id: 9, readAt: '2026-12-26' }, { id: 7, readAt: null }, { id: '4' }]), 7)
  assert.equal(newestUnread([{ id: 9, readAt: '2026-12-26' }]), 0)
})
