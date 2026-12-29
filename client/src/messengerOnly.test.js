import test from 'node:test'
import assert from 'node:assert/strict'
import { MESSENGER_HOME, isMessengerPage } from './messengerOnly.js'

test('messenger-only staff have the chat and their settings, and no other page', () => {
  for (const path of [MESSENGER_HOME, '/basic-user/chat/', '/Basic-User/settings']) assert.equal(isMessengerPage(path), true, path)
  for (const path of ['/basic-user', '/basic-user/', '/basic-user/customers', '/basic-user/chatter', '/supervisor/chat', '', null]) assert.equal(isMessengerPage(path), false, String(path))
})
