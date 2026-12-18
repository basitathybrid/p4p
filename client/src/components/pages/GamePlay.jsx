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

function savedUpright() {
  try { return localStorage.getItem(UPRIGHT_KEY) === '1' } catch { return false }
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
  // "Upright" switches this off and is remembered.
  const [upright, setUpright] = useState(savedUpright)
  const canTurn = isMobile && portrait && touch
  const sideways = canTurn && !upright
  const landscape = isMobile && (!portrait || sideways)
  const [loungeOpen, setLoungeOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const stageRef = useRef(null)
  const canFullscreen = Boolean(document.fullscreenEnabled)
  // The chat beside the game can be switched off for this game room by the platform owner.
  const { features } = useRoomFeatures('customer')
  const loungeOn = isOn(features, 'game_lounge')
  const loungeVisible = loungeOn && (!isMobile || loungeOpen)

  useEffect(() => {
    if (loungeVisible) setUnread(0)
  }, [loungeVisible])

  useEffect(() => {
    if (!isMobile || !loungeOpen) return undefined
    const onKey = (event) => { if (event.key === 'Escape') setLoungeOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMobile, loungeOpen])

  if (!game) return <Navigate to="/customer/games" replace />

  function handleNewMessages(count, visible) {
    if (!visible) setUnread((value) => value + count)
  }

  function toggleUpright() {
    const next = !upright
    setUpright(next)
    try { localStorage.setItem(UPRIGHT_KEY, next ? '1' : '0') } catch { /* private mode: just this visit */ }
  }

  function goFullscreen() {
    stageRef.current?.requestFullscreen?.().catch(() => {})
  }

  return (
    <div className={`game-play-page${isMobile && loungeOpen ? ' lounge-open' : ''}${landscape ? ' is-landscape' : ''}${sideways ? ' is-sideways' : ''}${loungeOn ? '' : ' no-lounge'}`}>
      <header className="game-play-bar">
        <Link to="/customer/games" className="game-play-back" aria-label="Back to games">
          ←<span> Back to games</span>
        </Link>
        <h1>{game.name}</h1>
        <span className="game-play-live"><i aria-hidden="true" />Live</span>
        <span className="game-play-spacer" />
        {canTurn && (
          <button type="button" className="game-play-tool" onClick={toggleUpright} aria-label={sideways ? 'Show the game upright' : 'Turn the game sideways'}>
            ⟳<span>{sideways ? ' Upright' : ' Sideways'}</span>
          </button>
        )}
        {canFullscreen && !isMobile && (
          <button type="button" className="game-play-tool" onClick={goFullscreen}>⛶ Full screen</button>
        )}
        <a className="game-play-tool" href={game.url} target="_blank" rel="noopener noreferrer">
          ↗<span> Open in new tab</span>
        </a>
      </header>

      <div className="game-play-body">
        <div className="game-play-stage" ref={stageRef}>
          <iframe
            src={game.url}
            title={`${game.name} game`}
            allow="autoplay; fullscreen; clipboard-write"
            allowFullScreen
          />
        </div>

        {loungeOn && (
          <div className="game-play-lounge">
            <GameLounge
              game={game}
              visible={loungeVisible}
              onNewMessages={handleNewMessages}
              onClose={isMobile ? () => setLoungeOpen(false) : undefined}
            />
          </div>
        )}
      </div>

      {loungeOn && isMobile && loungeOpen && (
        <button type="button" className="game-play-dim" aria-label="Close lounge" onClick={() => setLoungeOpen(false)} />
      )}

      {loungeOn && isMobile && !loungeOpen && (
        <button type="button" className="game-play-fab" onClick={() => setLoungeOpen(true)} aria-label={unread ? `Open lounge, ${unread} new messages` : 'Open lounge'}>
          <span aria-hidden="true">💬</span>
          {unread > 0 && <b>{unread > 99 ? '99+' : unread}</b>}
        </button>
      )}
    </div>
  )
}
