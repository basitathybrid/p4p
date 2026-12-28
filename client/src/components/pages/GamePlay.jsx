import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { getLoungeGame } from '../../data/popularGames'
import { GameLounge } from '../ui/GameLounge'
import './GamePlay.css'
import { trackEvent } from '../../analytics'
import { isOn, useRoomFeatures } from '../../roomFeatures'

// Phones, upright or turned sideways (a phone on its side is wide but short).
const MOBILE_QUERY = '(max-width: 860px), (max-height: 500px)'
const UPRIGHT_KEY = 'p4p_game_upright'
const CHAT_HIDDEN_KEY = 'p4p_game_chat_hidden'

function useMedia(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

function readFlag(key) {
  try { return localStorage.getItem(key) === '1' } catch { return false }
}

function saveFlag(key, on) {
  try { localStorage.setItem(key, on ? '1' : '0') } catch { /* private mode: just this visit */ }
}

// Drawn here, not typed as a symbol: iPhones show such symbols as emoji, or not at all.
function SizeIcon({ smaller = false }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={smaller ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
    </svg>
  )
}

export function CustomerGamePlayPage() {
  const { slug } = useParams()
  const game = getLoungeGame(slug)
  useEffect(() => { if (game) trackEvent('open_game', { game_name: game.name, where: 'lounge' }) }, [game])
  const isMobile = useMedia(MOBILE_QUERY)
  const portrait = useMedia('(orientation: portrait)')
  const touch = useMedia('(pointer: coarse)')
  // Games like Golden Dragon are played with the phone on its side. Many players keep
  // rotation lock on, so the screen stays upright: then we turn the whole game screen
  // (game, top bar and chat) sideways together, so everything faces the same way.
  // "Rotate" switches this off and on, and is remembered.
  const [upright, setUpright] = useState(() => readFlag(UPRIGHT_KEY))
  const canTurn = isMobile && portrait && touch
  const sideways = canTurn && !upright
  const landscape = isMobile && (!portrait || sideways)
  // The chat sits beside the game, open until the player hides it (remembered). On an upright
  // phone there is no room beside the game: there it is a drawer that starts closed.
  const drawer = isMobile && !landscape
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [chatHidden, setChatHidden] = useState(() => readFlag(CHAT_HIDDEN_KEY))
  // Maximized: no top bar, and the real full screen where the browser has one (iPhones do not).
  const [maximized, setMaximized] = useState(false)
  const [unread, setUnread] = useState(0)
  // The chat beside the game can be switched off for this game room by the platform owner.
  const { features } = useRoomFeatures('customer')
  const loungeOn = isOn(features, 'game_lounge')
  const loungeOpen = loungeOn && (drawer ? drawerOpen : !chatHidden)

  // The phone's keyboard always follows the phone, never our turned page. So while the player
  // types, the chat alone stands upright over the game, above the keyboard; afterwards
  // it goes back beside the game. The game itself is not touched, so it never reloads.
  const loungeRef = useRef(null)
  const [typing, setTyping] = useState(false)
  const typingUpright = sideways && loungeOpen && typing
  useEffect(() => {
    const lounge = loungeRef.current
    if (!typingUpright || !lounge) return undefined
    const view = window.visualViewport
    let keyboardSeen = false
    const fit = () => {
      // Android closes the keyboard but leaves the box active: that also ends the typing.
      const covered = view ? document.documentElement.clientHeight - view.height : 0
      if (covered > 120) keyboardSeen = true
      else if (keyboardSeen && covered < 60) return stopTyping()
      lounge.style.setProperty('--view-high', `${view ? view.height : window.innerHeight}px`)
      lounge.style.setProperty('--view-top', `${view ? view.offsetTop : 0}px`)
      return undefined
    }
    fit()
    view?.addEventListener('resize', fit)
    view?.addEventListener('scroll', fit)
    // Looked at regularly: a box that is taken off the page gives no sign that typing ended.
    const timer = setInterval(() => { if (!lounge.contains(document.activeElement)) setTyping(false) }, 300)
    return () => {
      view?.removeEventListener('resize', fit)
      view?.removeEventListener('scroll', fit)
      clearInterval(timer)
    }
  }, [typingUpright])

  function stopTyping() {
    document.activeElement?.blur?.()
    setTyping(false)
  }

  function showLounge(open) {
    if (drawer) return setDrawerOpen(open)
    setChatHidden(!open)
    saveFlag(CHAT_HIDDEN_KEY, !open)
  }

  useEffect(() => {
    if (loungeOpen) setUnread(0)
  }, [loungeOpen])

  useEffect(() => {
    if (!drawer || !drawerOpen) return undefined
    const onKey = (event) => { if (event.key === 'Escape') setDrawerOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawer, drawerOpen])

  // Leaving full screen in the browser's own way (Escape, a swipe) brings the top bar back.
  useEffect(() => {
    if (!maximized) return undefined
    const onChange = () => { if (!document.fullscreenElement) setMaximized(false) }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [maximized])

  useEffect(() => () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}) }, [])

  if (!game) return <Navigate to="/customer/games" replace />

  function handleNewMessages(count, visible) {
    if (!visible) setUnread((value) => value + count)
  }

  function toggleUpright() {
    const next = !upright
    setUpright(next)
    saveFlag(UPRIGHT_KEY, next)
  }

  // The whole document, not the game alone: that keeps the chat, and the sideways turn.
  function maximize() {
    setMaximized(true)
    document.documentElement.requestFullscreen?.().catch(() => {})
  }

  function restore() {
    setMaximized(false)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  }

  return (
    <div className={`game-play-page${loungeOpen ? ' lounge-open' : ''}${maximized ? ' is-maximized' : ''}${landscape ? ' is-landscape' : ''}${sideways ? ' is-sideways' : ''}${typingUpright ? ' is-typing' : ''}`}>
      <header className="game-play-bar">
        <Link to="/customer/games" className="game-play-back" aria-label="Back to games">
          ←<span> Back to games</span>
        </Link>
        <h1>{game.name}</h1>
        <span className="game-play-live"><i aria-hidden="true" />Live</span>
        <span className="game-play-spacer" />
        {canTurn && (
          <button type="button" className="game-play-tool" onClick={toggleUpright} aria-label={sideways ? 'Rotate the game upright' : 'Rotate the game sideways'}>
            ⟳<span> Rotate</span>
          </button>
        )}
        <button type="button" className="game-play-tool" onClick={maximize} aria-label="Maximize the game">
          <SizeIcon /><span>Maximize</span>
        </button>
      </header>

      <div className="game-play-body">
        <div className="game-play-stage">
          <iframe
            src={game.url}
            title={`${game.name} game`}
            allow="autoplay; fullscreen; clipboard-write"
            allowFullScreen
          />
        </div>

        {loungeOn && (
          <div
            className="game-play-lounge"
            ref={loungeRef}
            onFocus={(event) => { if (event.target.matches('input')) setTyping(true) }}
            onBlur={(event) => { if (!typingUpright && event.target.matches('input')) setTyping(false) }}
          >
            <GameLounge
              game={game}
              visible={loungeOpen}
              onNewMessages={handleNewMessages}
              onClose={typingUpright ? stopTyping : () => showLounge(false)}
              turned={sideways && !typingUpright}
              closeLabel={typingUpright ? 'Back to game' : undefined}
            />
          </div>
        )}
      </div>

      {maximized && (
        <button type="button" className="game-play-restore" onClick={restore} aria-label="Make the game smaller, show the top bar">
          <SizeIcon smaller />
        </button>
      )}

      {drawer && loungeOpen && (
        <button type="button" className="game-play-dim" aria-label="Close lounge" onClick={() => showLounge(false)} />
      )}

      {loungeOn && !loungeOpen && (
        <button type="button" className="game-play-fab" onClick={() => showLounge(true)} aria-label={unread ? `Open lounge, ${unread} new messages` : 'Open lounge'}>
          <span aria-hidden="true">💬</span>
          {unread > 0 && <b>{unread > 99 ? '99+' : unread}</b>}
        </button>
      )}
    </div>
  )
}
