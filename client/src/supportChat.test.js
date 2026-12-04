import test from 'node:test'
import assert from 'node:assert/strict'
import { getSupportAttachmentError, getSupportSenderName, SUPPORT_MAX_ATTACHMENT_BYTES } from './supportChat.js'

test('support attachments show a validation message only above the size limit', () => {
  assert.equal(getSupportAttachmentError(null), '')
  assert.equal(getSupportAttachmentError({ size: SUPPORT_MAX_ATTACHMENT_BYTES }), '')
  assert.match(getSupportAttachmentError({ size: SUPPORT_MAX_ATTACHMENT_BYTES + 1 }), /100 MiB/)
})

test('anonymous support messages use the visitor name when available', () => {
  const anonymousMessage = { senderRole: 'anonymous', senderName: 'Anonymous visitor' }
  assert.equal(getSupportSenderName(anonymousMessage, { facebookName: '  Player Name  ' }), 'Player Name')
  assert.equal(getSupportSenderName(anonymousMessage, null), 'Anonymous visitor')
  assert.equal(getSupportSenderName(anonymousMessage, { facebookName: '  ' }), 'Anonymous visitor')
  assert.equal(getSupportSenderName({ senderRole: 'supervisor', senderName: 'Maria' }, { facebookName: 'Player Name' }), 'Maria')
})
