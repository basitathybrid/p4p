import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { HomeInfoPopup } from './HomeInfoPopup'
import { isChatLocked, isOn, useRoomFeatures } from '../../roomFeatures'
import './LiveChatButton.css'

const INFO = {
  title: 'Chat With Us',
  icon: '💬',
  text: 'Sign in and choose your gameroom to message now.',
}

// The home page's Chat button. Messages go to a game room's own team, so visitors sign in and
// choose their game room first; then the chat opens. `boxed`: a box of the page (phones and
// tablets) instead of the floating button.
export function HomeChat({ boxed = false }) {
  const { features } = useRoomFeatures()
  const [open, setOpen] = useState(false)
  if (!isOn(features, 'support_chat') && !isChatLocked(features)) return null
  return (
    <>
      {boxed ? (
        <button type="button" className="p4p-feature-card live-chat-box" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <span aria-hidden="true">💬</span>
          <strong>Chat</strong>
        </button>
      ) : (
        <div className="live-chat">
          <button type="button" className="live-chat-button" aria-label="Chat" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            <Icon name="message" /><span>Chat</span>
          </button>
        </div>
      )}
      {open && (
        <HomeInfoPopup info={INFO} onClose={() => setOpen(false)}>
          <div className="home-info-actions">
            <Link to="/login" state={{ chat: true }} className="is-main">Sign In</Link>
            <Link to="/signup">Create Account</Link>
          </div>
        </HomeInfoPopup>
      )}
    </>
  )
}
