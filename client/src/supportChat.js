export const SUPPORT_REFRESH_INTERVAL_MS = 10000
export const SUPPORT_MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024
export const SUPPORT_MAX_ATTACHMENT_LABEL = '100 MiB'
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
