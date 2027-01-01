import test from 'node:test'
import assert from 'node:assert/strict'
import { formatSupportTime, formatSupportWaiting, getSupportAttachmentError, getSupportPreviewKind, getSupportSenderName, getSupportWaitLevel, leaveSupportChat, SUPPORT_MAX_ATTACHMENT_BYTES, supportMessageTime, withSupportMessageTimes, sendSupportFile, supportSendingText, waitWarning } from './supportChat.js'

test('support attachments show a validation message only above the size limit', () => {
  assert.equal(getSupportAttachmentError(null), '')
  assert.equal(getSupportAttachmentError({ size: SUPPORT_MAX_ATTACHMENT_BYTES }), '')
  assert.match(getSupportAttachmentError({ size: SUPPORT_MAX_ATTACHMENT_BYTES + 1 }), /50 MB/)
  assert.match(getSupportAttachmentError({ size: 80 * 1024 * 1024, type: 'video/mp4' }), /too big \(80 MB\).*trim the video/)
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

test('inbox times are shown in Eastern time with today, yesterday or the date', () => {
  const now = new Date('2026-12-06T20:00:00Z') // 3:00 PM ET on Dec 6
  assert.equal(formatSupportTime(new Date('2026-12-06T19:42:00Z'), now), '2:42 PM ET')
  assert.equal(formatSupportTime(new Date('2026-12-06T06:10:00Z'), now), '1:10 AM ET')
  assert.equal(formatSupportTime(new Date('2026-12-06T04:30:00Z'), now), 'Yesterday, 11:30 PM ET')
  assert.equal(formatSupportTime(new Date('2026-12-04T15:05:00Z'), now), 'Dec 4, 10:05 AM ET')
  assert.equal(formatSupportTime(new Date('2026-07-04T16:00:00Z'), new Date('2026-07-04T20:00:00Z')), '12:00 PM ET')
  assert.equal(formatSupportTime(new Date('nope'), now), '')
})

test('waiting customers are flagged late after 5 minutes and overdue after 15', () => {
  assert.equal(getSupportWaitLevel(null), null)
  assert.equal(getSupportWaitLevel(299), 'new')
  assert.equal(getSupportWaitLevel(300), 'late')
  assert.equal(getSupportWaitLevel(899), 'late')
  assert.equal(getSupportWaitLevel(900), 'overdue')
  assert.equal(formatSupportWaiting(null), '')
  assert.equal(formatSupportWaiting(30), 'Waiting under 1 min')
  assert.equal(formatSupportWaiting(12 * 60 + 40), 'Waiting 12 min')
  assert.equal(formatSupportWaiting(2 * 3600), 'Waiting 2 h')
  assert.equal(formatSupportWaiting(2 * 3600 + 5 * 60), 'Waiting 2 h 5 min')
  assert.equal(formatSupportWaiting(27 * 3600), 'Waiting 1 d 3 h')
})

test('message times come from the server age and stay fixed between refreshes', () => {
  const now = Date.UTC(2026, 11, 6, 20, 0, 0)
  const [first] = withSupportMessageTimes([{ id: 7, secondsAgo: 120, createdAt: '2026-12-07T01:58:00.000Z' }], [], now)
  assert.equal(first.createdAtMs, now - 120000)
  assert.equal(formatSupportTime(new Date(supportMessageTime(first)), new Date(now)), '2:58 PM ET')
  const [again] = withSupportMessageTimes([{ id: 7, secondsAgo: 125 }], [first], now + 4000)
  assert.equal(again.createdAtMs, first.createdAtMs)
  const [old] = withSupportMessageTimes([{ id: 8, createdAt: '2026-12-06T15:00:00.000Z' }], [], now)
  assert.equal(supportMessageTime(old), Date.UTC(2026, 11, 6, 15, 0, 0))
})

test('iPhone HEIC photos get a clear message telling the customer what to do instead', () => {
  for (const file of [{ type: 'image/heic', name: 'IMG_0001.HEIC', size: 10 }, { type: '', name: 'IMG_0002.heic', size: 10 }, { type: 'image/heif', name: 'x', size: 10 }]) {
    assert.match(getSupportAttachmentError(file), /HEIC photos are not supported.*Photos library or send a screenshot/)
  }
  assert.equal(getSupportAttachmentError({ type: 'image/jpeg', name: 'IMG_0001.JPG', size: 10 }), '')
})

test('leaving the chat goes back to the previous page, or to the dashboard when the chat was opened directly', () => {
  const calls = []
  const navigate = (to) => calls.push(to)
  leaveSupportChat(navigate, { idx: 3 })
  leaveSupportChat(navigate, { idx: 0 })
  leaveSupportChat(navigate, null)
  assert.deepEqual(calls, [-1, '/customer', '/customer'])
})

test('sending a file says how far it is, and why it was not sent', async () => {
  const send = async (finish) => {
    const seen = { headers: {}, percent: [] }
    class Request {
      upload = {}
      open(method, url) { seen.url = `${method} ${url}` }
      setRequestHeader(name, value) { seen.headers[name] = value }
      send() { this.upload.onprogress({ lengthComputable: true, loaded: 45.9, total: 100 }); finish(this) }
    }
    seen.error = await sendSupportFile({ url: '/x', token: 't', file: { name: 'my video.mov', type: '' }, onProgress: (value) => seen.percent.push(value), Request }).then(() => null, (error) => error)
    return seen
  }
  const answer = (status, responseText) => (request) => { Object.assign(request, { status, responseText }); request.onload() }
  const sent = await send(answer(201, '{}'))
  assert.deepEqual([sent.error, sent.percent, sent.url, sent.headers['Content-Type'], sent.headers['X-File-Name']], [null, [45], 'POST /x', 'application/octet-stream', 'my%20video.mov'])
  const refused = await send(answer(400, '{"message":"Too big."}'))
  assert.deepEqual([refused.error.message, refused.error.status], ['Too big.', 400])
  assert.match((await send(answer(404, '<html>'))).error.message, /not sent \(404\)/)
  assert.match((await send((request) => request.onerror())).error.message, /connection was lost/)
  assert.deepEqual([supportSendingText(45), supportSendingText(100)], ['Sending 45%', 'Almost done…'])
})

test('the strike warning shows in the last minute, for the longest wait, and not for a manager\'s chat', () => {
  const now = 1_000_000_000
  const wait = (name, seconds, more = {}) => ({ name, waitingSinceMs: seconds === null ? null : now - seconds * 1000, ...more })
  assert.equal(waitWarning([wait('a', 239), wait('b', 300), wait('c', null)], now), null)
  assert.equal(waitWarning([wait('a', 250, { needsManager: true }), wait('b', 250, { isAnonymous: 1 })], now), null)
  const warning = waitWarning([wait('a', 241), wait('b', 270), wait('c', 20)], now)
  assert.deepEqual([warning.item.name, warning.secondsLeft, warning.others], ['b', 30, 1])
})
