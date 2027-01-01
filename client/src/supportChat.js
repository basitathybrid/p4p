export const SUPPORT_REFRESH_INTERVAL_MS = 10000
export const SUPPORT_MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024
export const SUPPORT_MAX_ATTACHMENT_LABEL = '50 MB'
export const SUPPORT_UNREAD_CHANGED = 'p4p-support-unread-changed'

export const SUPPORT_HEIC_MESSAGE = 'iPhone HEIC photos are not supported. Choose the photo from your Photos library or send a screenshot instead.'

export function isHeicFile(file) {
  return Boolean(file) && (/^image\/hei[cf]/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || ''))
}

export function getSupportAttachmentError(file) {
  if (isHeicFile(file)) return SUPPORT_HEIC_MESSAGE
  return file && file.size > SUPPORT_MAX_ATTACHMENT_BYTES
    ? `This file is too big (${Math.ceil(file.size / 1024 / 1024)} MB). The limit is ${SUPPORT_MAX_ATTACHMENT_LABEL}.${/^video\//.test(file.type || '') ? ' Please trim the video or send a shorter one.' : ' Please choose a smaller one.'}`
    : ''
}

export function getSupportSenderName(message, prechatDetails) {
  if (message.senderRole === 'anonymous') {
    return prechatDetails?.facebookName?.trim() || 'Anonymous visitor'
  }
  return message.senderName
}

// How the chat shows an attachment: photos inline, videos the browser can play in place,
// everything else (PDF, 3GP...) as a download only.
export function getSupportPreviewKind(type) {
  const value = String(type || '').toLowerCase()
  if (['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(value)) return 'image'
  if (['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'].includes(value)) return 'video'
  return 'file'
}

const EASTERN = 'America/New_York'
const easternDay = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: EASTERN, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
const easternClock = (date) => new Intl.DateTimeFormat('en-US', { timeZone: EASTERN, hour: 'numeric', minute: '2-digit' }).format(date)

// When a chat message was sent, in Eastern time like the rest of the app:
// "3:42 PM ET", "Yesterday, 3:42 PM ET" or "Dec 4, 3:42 PM ET".
export function formatSupportTime(date, now = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return ''
  const clock = `${easternClock(date)} ET`
  const day = easternDay(date)
  if (day === easternDay(now)) return clock
  if (day === easternDay(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return `Yesterday, ${clock}`
  const label = new Intl.DateTimeFormat('en-US', { timeZone: EASTERN, month: 'short', day: 'numeric' }).format(date)
  return `${label}, ${clock}`
}

// Reply-time targets for staff: a customer waiting 5+ minutes is late, 15+ minutes overdue.
export const SUPPORT_REPLY_LATE_SECONDS = 5 * 60
export const SUPPORT_REPLY_OVERDUE_SECONDS = 15 * 60

export function getSupportWaitLevel(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return null
  if (seconds >= SUPPORT_REPLY_OVERDUE_SECONDS) return 'overdue'
  if (seconds >= SUPPORT_REPLY_LATE_SECONDS) return 'late'
  return 'new'
}

// "Waiting under 1 min", "Waiting 12 min", "Waiting 2 h 5 min", "Waiting 1 d 3 h".
export function formatSupportWaiting(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return ''
  const minutes = Math.floor(Math.max(0, seconds) / 60)
  if (minutes < 1) return 'Waiting under 1 min'
  if (minutes < 60) return `Waiting ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Waiting ${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`
  const days = Math.floor(hours / 24)
  return `Waiting ${days} d${hours % 24 ? ` ${hours % 24} h` : ''}`
}

// The moment each message was sent, on this device's clock: the server says how many seconds
// ago (from the database clock). A message keeps the moment it was first given, so its time
// does not flicker between refreshes.
export function withSupportMessageTimes(messages, previous = [], now = Date.now()) {
  const known = new Map(previous.filter((item) => Number.isFinite(item.createdAtMs)).map((item) => [item.id, item.createdAtMs]))
  return messages.map((message) => {
    if (known.has(message.id)) return { ...message, createdAtMs: known.get(message.id) }
    const fromAge = Number.isFinite(message.secondsAgo) ? now - message.secondsAgo * 1000 : NaN
    return { ...message, createdAtMs: Number.isFinite(fromAge) ? fromAge : new Date(message.createdAt).getTime() }
  })
}

export function supportMessageTime(message) {
  return Number.isFinite(message.createdAtMs) ? message.createdAtMs : new Date(message.createdAt).getTime()
}

// Leaving the customer chat on a phone ("Minimize", or tapping Chat again in the
// bottom bar): go back to where the chat was opened from, or to the dashboard when
// the chat was opened directly (no earlier page in this tab).
export function leaveSupportChat(navigate, historyState = typeof window === 'undefined' ? null : window.history.state) {
  if (historyState && historyState.idx > 0) navigate(-1)
  else navigate('/customer')
}

export const SUPPORT_UPLOAD_LOST = 'The file was not sent: the connection was lost. Please try again.'

// Sends a chat file and says how much of it has gone out (0 to 100), which fetch cannot do.
export function sendSupportFile({ url, token, file, onProgress, Request = window.XMLHttpRequest }) {
  return new Promise((resolve, reject) => {
    const request = new Request()
    request.open('POST', url)
    request.setRequestHeader('Authorization', `Bearer ${token}`)
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    request.setRequestHeader('X-File-Name', encodeURIComponent(file.name))
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.floor((event.loaded / event.total) * 100)) }
    request.onerror = () => reject(new Error(SUPPORT_UPLOAD_LOST))
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) { resolve(); return }
      let message = ''
      try { message = JSON.parse(request.responseText).message } catch { /* not an answer of our server */ }
      reject(Object.assign(new Error(message || `The file was not sent (${request.status}). Please try again.`), { status: request.status }))
    }
    request.send(file)
  })
}

// Next to the file's name while it goes out. At 100 the server is still putting it away.
export function supportSendingText(percent) {
  return percent >= 100 ? 'Almost done…' : `Sending ${percent}%`
}

// A basic user gets a strike when a player waits this long (server/chatStrikes.js), and a warning a minute before.
export const REPLY_STRIKE_SECONDS = 5 * 60
export const REPLY_WARNING_SECONDS = 4 * 60

// The chat closest to a strike, the seconds that are left and how many others are as late. Visitors without an
// account and chats that wait for a manager never give a strike.
export function waitWarning(conversations, now) {
  const late = conversations
    .filter((item) => item.waitingSinceMs !== null && !item.isAnonymous && !item.needsManager)
    .map((item) => ({ item, waited: Math.floor((now - item.waitingSinceMs) / 1000) }))
    .filter(({ waited }) => waited >= REPLY_WARNING_SECONDS && waited < REPLY_STRIKE_SECONDS)
    .sort((a, b) => b.waited - a.waited)
  if (!late.length) return null
  return { item: late[0].item, secondsLeft: REPLY_STRIKE_SECONDS - late[0].waited, others: late.length - 1 }
}
