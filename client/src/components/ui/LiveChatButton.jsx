import { useEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { Icon } from './Icon'
import { hideLiveChat, loadLiveChat, openLiveChat, useLiveChat } from '../../liveChat'
import { isChatLocked, useRoomFeatures } from '../../roomFeatures'
import { FULL_SCREEN } from '../../homeFit'
import { isFullScreenPage, isHomePath } from '../../routes'
import './LiveChatButton.css'

// The website's LiveChat, on the front page and all players' pages while the game room has
// it on. Not beside a game: players have their own chat there.
export default function LiveChatButton() {
  const { pathname } = useLocation()
  const isPlayerPage = /^\/customer(\/|$)/i.test(pathname) && !isFullScreenPage(pathname)
  const { features } = useRoomFeatures(isPlayerPage ? 'customer' : undefined)
  const shown = (isPlayerPage || isHomePath(pathname)) && isChatLocked(features)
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

  // On the front page of phones and tablets the button is a box of the page (LiveChatBox).
  const boxed = useMediaQuery(FULL_SCREEN) && isHomePath(pathname)
  if (!shown || status === 'open' || (boxed && status !== 'error')) return null
  const opening = status === 'opening'
  return (
    <div className={`live-chat${isPlayerPage ? ' is-player' : ''}`}>
      {status === 'error' && <p className="live-chat-error" role="alert">Live Chat couldn&apos;t open. Please try again.</p>}
      {!boxed && <button
        type="button"
        className={`live-chat-button${opening ? ' is-opening' : ''}`}
        onClick={openLiveChat}
        aria-busy={opening}
        aria-label={`${opening ? 'Opening Live Chat' : 'Live Chat'}${unread ? `, ${unread} new messages` : ''}`}
      >
        <Icon name="message" />
        <span>{opening ? 'Opening…' : 'Live Chat'}</span>
        {unread > 0 && <em aria-hidden="true">{unread > 99 ? '99+' : unread}</em>}
      </button>}
    </div>
  )
}

function useMediaQuery(query) {
  return useSyncExternalStore((changed) => {
    const media = window.matchMedia(query)
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, () => window.matchMedia(query).matches)
}

// The same button as a box of the front page, so nothing floats over that page.
export function LiveChatBox() {
  const { features } = useRoomFeatures()
  const { status, unread } = useLiveChat()
  if (!isChatLocked(features)) return null
  const opening = status === 'opening'
  return (
    <button type="button" className="p4p-feature-card live-chat-box" onClick={openLiveChat} aria-busy={opening}>
      <span aria-hidden="true">💬</span>
      <strong>{opening ? 'Opening…' : 'Live Chat'}</strong>
      {unread > 0 && <em aria-label={`${unread} new messages`}>{unread > 99 ? '99+' : unread}</em>}
    </button>
  )
}
