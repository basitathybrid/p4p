import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Icon } from './Icon'
import { hideLiveChat, loadLiveChat, openLiveChat, useLiveChat } from '../../liveChat'
import { isChatLocked, useRoomFeatures } from '../../roomFeatures'
import { isFullScreenPage } from '../../routes'
import './LiveChatButton.css'

// The website's LiveChat, on all players' pages while the game room has it on. Not beside a
// game: players have their own chat there.
export default function LiveChatButton() {
  const { pathname } = useLocation()
  const isPlayerPage = /^\/customer(\/|$)/i.test(pathname) && !isFullScreenPage(pathname)
  const { features } = useRoomFeatures(isPlayerPage ? 'customer' : undefined)
  const shown = isPlayerPage && isChatLocked(features)
  const { status, unread } = useLiveChat()

  useEffect(() => {
    if (!shown) {
      hideLiveChat()
      return undefined
    }
    // After the page itself has loaded, so it never slows the page down.
    const timer = window.setTimeout(loadLiveChat, 700)
    return () => window.clearTimeout(timer)
  }, [shown])

  if (!shown || status === 'open') return null
  const opening = status === 'opening'
  return (
    <div className="live-chat is-player">
      {status === 'error' && <p className="live-chat-error" role="alert">Live Chat couldn&apos;t open. Please try again.</p>}
      <button
        type="button"
        className={`live-chat-button${opening ? ' is-opening' : ''}`}
        onClick={openLiveChat}
        aria-busy={opening}
        aria-label={`${opening ? 'Opening Live Chat' : 'Live Chat'}${unread ? `, ${unread} new messages` : ''}`}
      >
        <Icon name="message" />
        <span>{opening ? 'Opening…' : 'Live Chat'}</span>
        {unread > 0 && <em aria-hidden="true">{unread > 99 ? '99+' : unread}</em>}
      </button>
    </div>
  )
}
