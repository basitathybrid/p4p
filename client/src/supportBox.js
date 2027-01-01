// The player's private chat with the staff, in the box over the page (SupportBox.jsx).

const GAP_MS = 60 * 60 * 1000

// Messages already here and the newest ones, each once and in order. The same list comes back when nothing
// changed, so the chat does not move under the player.
export function joinMessages(current, fresh) {
  const all = new Map(current.map((message) => [message.id, message]))
  let changed = false
  for (const { secondsAgo: _, ...message } of fresh) {
    const before = all.get(message.id)
    const next = { ...message, createdAtMs: before?.createdAtMs ?? message.createdAtMs }
    if (before && JSON.stringify(before) === JSON.stringify(next)) continue
    changed = true
    all.set(message.id, next)
  }
  if (!changed) return current
  return [...all.values()].sort((a, b) => a.id - b.id)
}

// A time stands over the first message and after an hour of silence; a name only where the writer changes.
export function withMarks(messages) {
  return messages.map((message, index) => {
    const before = messages[index - 1]
    const pause = !before || message.createdAtMs - before.createdAtMs > GAP_MS
    return { message, own: message.senderRole === 'customer', pause, named: pause || before.senderRole !== message.senderRole || before.senderName !== message.senderName }
  })
}

// Our own chat opens in the box where the server says it is on and the room does not use LiveChat.
export function hasSupportBox(features) {
  return features?.support_chat === true && features?.live_chat !== true
}
