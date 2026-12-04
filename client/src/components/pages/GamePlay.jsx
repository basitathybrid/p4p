import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { getLoungeGame } from '../../data/popularGames'
import { GameLounge } from '../ui/GameLounge'
import './GamePlay.css'

const MOBILE_QUERY = '(max-width: 860px)'

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches)
  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY)
    const update = () => setIsMobile(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return isMobile
}

export function CustomerGamePlayPage() {
  const { slug } = useParams()
  const game = getLoungeGame(slug)
  const isMobile = useIsMobile()
  const [loungeOpen, setLoungeOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const stageRef = useRef(null)
  const canFullscreen = Boolean(document.fullscreenEnabled)
  const loungeVisible = !isMobile || loungeOpen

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

  function goFullscreen() {
    stageRef.current?.requestFullscreen?.().catch(() => {})
  }

  return (
    <div className={`game-play-page ${isMobile && loungeOpen ? 'lounge-open' : ''}`}>
      <header className="game-play-bar">
        <Link to="/customer/games" className="game-play-back" aria-label="Back to games">
          ←<span> Back to games</span>
        </Link>
        <h1>{game.name}</h1>
        <span className="game-play-live"><i aria-hidden="true" />Live</span>
        <span className="game-play-spacer" />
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

        <div className="game-play-lounge">
          <GameLounge
            game={game}
            visible={loungeVisible}
            onNewMessages={handleNewMessages}
            onClose={isMobile ? () => setLoungeOpen(false) : undefined}
          />
        </div>
      </div>

      {isMobile && loungeOpen && (
        <button type="button" className="game-play-dim" aria-label="Close lounge" onClick={() => setLoungeOpen(false)} />
      )}

      {isMobile && !loungeOpen && (
        <button type="button" className="game-play-fab" onClick={() => setLoungeOpen(true)} aria-label={unread ? `Open lounge, ${unread} new messages` : 'Open lounge'}>
          <span aria-hidden="true">💬</span>
          {unread > 0 && <b>{unread > 99 ? '99+' : unread}</b>}
        </button>
      )}
    </div>
  )
}
