import test from 'node:test'
import assert from 'node:assert/strict'
import { getSupportAttachmentError, getSupportPreviewKind, getSupportSenderName, SUPPORT_MAX_ATTACHMENT_BYTES } from './supportChat.js'

test('support attachments show a validation message only above the size limit', () => {
  assert.equal(getSupportAttachmentError(null), '')
  assert.equal(getSupportAttachmentError({ size: SUPPORT_MAX_ATTACHMENT_BYTES }), '')
  assert.match(getSupportAttachmentError({ size: SUPPORT_MAX_ATTACHMENT_BYTES + 1 }), /50 MB/)
})

test('anonymous support messages use the visitor name when available', () => {
  const anonymousMessage = { senderRole: 'anonymous', senderName: 'Anonymous visitor' }
  assert.equal(getSupportSenderName(anonymousMessage, { facebookName: '  Player Name  ' }), 'Player Name')
  assert.equal(getSupportSenderName(anonymousMessage, null), 'Anonymous visitor')
  assert.equal(getSupportSenderName(anonymousMessage, { facebookName: '  ' }), 'Anonymous visitor')
  assert.equal(getSupportSenderName({ senderRole: 'supervisor', senderName: 'Maria' }, { facebookName: 'Player Name' }), 'Maria')
})

test('photos and playable videos get a preview, other files are download only', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/gif', 'IMAGE/WEBP']) assert.equal(getSupportPreviewKind(type), 'image')
  for (const type of ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v']) assert.equal(getSupportPreviewKind(type), 'video')
  for (const type of ['application/pdf', 'video/3gpp', 'video/3gpp2', '', null, undefined]) assert.equal(getSupportPreviewKind(type), 'file')
})
