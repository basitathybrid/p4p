import { formatSupportTime, formatSupportWaiting, getSupportWaitLevel } from '../../supportChat'
import { inboxTime, markWords } from '../../chatSearch'
import { initials } from '../../initials'
import { Icon } from './Icon'

// The staff messenger's lists: chats, what a search finds, and what basic users sent on to a manager.
// A chat is one player in one game room, so the same player can stand here once for each room.
const FILE_WORDS = [['image/', '📷 Photo'], ['video/', '🎬 Video'], ['', '📎 File']]
const lastWords = (item) => {
  const text = item.lastText?.trim() || (item.lastFileType ? FILE_WORDS.find(([start]) => item.lastFileType.startsWith(start))[1] : '')
  const byStaff = item.lastSenderRole === 'supervisor' || item.lastSenderRole === 'basic'
  return byStaff && item.lastAnsweredBy ? `${item.lastAnsweredBy}: ${text}` : text
}

const Mark = ({ name }) => <span className="person-mark" aria-hidden="true">{initials(name)}</span>
const isOpen = (chat, item) => chat.phone === item.phone && chat.roomId === item.roomId

function ChatRow({ item, open, withRoom, onOpen }) {
  const waited = item.waitingSinceMs === null ? null : (Date.now() - item.waitingSinceMs) / 1000
  const left = item.isAnonymous && !item.isActive
  const unread = Number(item.unreadCount)
  return (
    <button type="button" className={`chat-row${open ? ' selected' : ''}`} aria-current={open || undefined} onClick={() => onOpen({ phone: item.phone, roomId: item.roomId, name: item.name })}>
      <Mark name={item.name} />
      <span className="chat-row-text">
        <b>{item.name}</b>
        <span className="chat-row-last">{lastWords(item)}</span>
        <span className="chat-row-marks">
          {withRoom && <em>{item.roomName}</em>}
          {item.needsManager && <span className="support-inbox-wait manager">Manager needed</span>}
          {waited !== null && (left ? <span className="support-inbox-wait missed">Visitor left</span> : waited >= 60 && <span className={`support-inbox-wait ${getSupportWaitLevel(waited)}`}>{formatSupportWaiting(waited)}</span>)}
          {item.isWaiting && <span className="support-waiting">Waiting for approval</span>}
        </span>
      </span>
      <span className="chat-row-side">
        {item.lastMessageAtMs !== null && <time dateTime={new Date(item.lastMessageAtMs).toISOString()} title={formatSupportTime(new Date(item.lastMessageAtMs))}>{inboxTime(formatSupportTime(new Date(item.lastMessageAtMs)))}</time>}
        {unread > 0 && <i aria-label={`${unread} unread messages`}>{unread > 99 ? '99+' : unread}</i>}
      </span>
    </button>
  )
}

export function ChatList({ conversations, chat, withRoom, onOpen }) {
  return conversations.map((item) => <ChatRow key={`${item.roomId}:${item.phone}`} item={item} open={isOpen(chat, item)} withRoom={withRoom} onOpen={onOpen} />)
}

// Like other messengers: first the people, then every message with the words. A message opens its chat there.
export function ChatSearchResults({ found, words, chat, withRoom, onOpen }) {
  if (!found) return <p role="status">Searching…</p>
  if (!found.conversations.length && !found.messages.length) return <p role="status">Nothing found for “{words}”.</p>
  return (
    <>
      {found.conversations.length > 0 && <h3>Chats</h3>}
      <ChatList conversations={found.conversations} chat={chat} withRoom={withRoom} onOpen={onOpen} />
      {found.messages.length > 0 && <h3>Messages</h3>}
      {found.messages.map((message) => {
        const text = message.body?.trim() || message.fileName || ''
        const byStaff = message.senderRole === 'supervisor' || message.senderRole === 'basic'
        return (
          <button key={message.id} type="button" className="chat-row is-message" onClick={() => onOpen({ phone: message.phone, roomId: message.roomId, name: message.name, messageId: message.id })}>
            <span className="chat-row-text">
              <b>{message.name}</b>
              <span className="chat-row-last">{byStaff && `${message.senderName}: `}{markWords(text, words).map((part, index) => (part.hit ? <mark key={index}>{part.text}</mark> : part.text))}</span>
              {withRoom && <span className="chat-row-marks"><em>{message.roomName}</em></span>}
            </span>
            <span className="chat-row-side"><time>{inboxTime(formatSupportTime(new Date(message.atMs)))}</time></span>
          </button>
        )
      })}
      {found.moreMessages && <p>More messages fit. Add a word to find the right one.</p>}
    </>
  )
}

// What basic users sent on to a manager, under the name of its game room (Damian, 2026-12-31).
export function ForwardedList({ forwarded, chat, onOpen }) {
  if (!forwarded) return <p role="status">Loading…</p>
  if (!forwarded.total) return <p className="chat-none"><Icon name="check" />Nothing is waiting for a manager.</p>
  return forwarded.rooms.map((room) => (
    <section key={room.id} className="chat-forwarded" aria-labelledby={`forwarded-${room.id}`}>
      <h3 id={`forwarded-${room.id}`}>{room.name}<i>{room.calls.length}</i></h3>
      {room.calls.map((call) => {
        const open = chat.phone === call.conversation && chat.roomId === room.id
        return (
          <button key={call.id} type="button" className={`chat-row${open ? ' selected' : ''}`} aria-current={open || undefined} onClick={() => onOpen({ phone: call.conversation, roomId: room.id, name: call.name })}>
            <Mark name={call.name} />
            <span className="chat-row-text">
              <b>{call.name}</b>
              {call.note && <span className="chat-row-last is-note">{call.note}</span>}
              <span className="chat-row-marks"><span>From {call.askedBy}</span><span className={`support-inbox-wait ${getSupportWaitLevel(call.secondsAgo)}`}>{formatSupportWaiting(call.secondsAgo)}</span></span>
            </span>
            <Icon name="chevron" />
          </button>
        )
      })}
    </section>
  ))
}
