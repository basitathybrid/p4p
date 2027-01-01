import { useEffect, useState } from 'react'
import { waitWarning } from '../../supportChat'
import { Icon } from './Icon'

// Basic users, over their messenger: a player has waited 4 minutes, and at 5 there is a strike
// (server/chatStrikes.js). The longest wait first; a tap opens that chat.
export function ReplyWarning({ conversations, chat, onOpen }) {
  const [now, setNow] = useState(() => Date.now())
  const warning = waitWarning(conversations, now)
  const waiting = conversations.some((item) => item.waitingSinceMs !== null)
  useEffect(() => {
    if (!waiting) return undefined
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [waiting, conversations])
  if (!warning) return null
  const { item, secondsLeft, others } = warning
  const open = chat.phone === item.phone && chat.roomId === item.roomId
  return (
    <div className="reply-warning">
      <Icon name="clock" />
      <p><b role="status">{item.name} is waiting</b><span>Strike in <time>{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</time>{others > 0 && ` · ${others} more waiting`}</span></p>
      {!open && <button type="button" onClick={() => onOpen({ phone: item.phone, roomId: item.roomId, name: item.name })}>Reply</button>}
    </div>
  )
}
