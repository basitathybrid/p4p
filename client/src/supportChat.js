export const SUPPORT_REFRESH_INTERVAL_MS = 10000
export const SUPPORT_MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024
export const SUPPORT_MAX_ATTACHMENT_LABEL = '50 MB'
export const SUPPORT_UNREAD_CHANGED = 'p4p-support-unread-changed'

export function getSupportAttachmentError(file) {
  return file && file.size > SUPPORT_MAX_ATTACHMENT_BYTES
    ? `Attachments must be ${SUPPORT_MAX_ATTACHMENT_LABEL} or smaller. Please choose another file.`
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
