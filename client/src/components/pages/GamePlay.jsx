import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { getLoungeGame } from '../../data/popularGames'
import { miniGame } from '../../data/gameTiles'
import { GameLounge } from '../ui/GameLounge'
import './GamePlay.css'
import { trackEvent } from '../../analytics'
import { gamePoints, menuNote } from '../../gamePoints'
import { levelGame } from '../../levelGame'
import { playClock } from '../../playClock'
import { requestMiniGames, useGamesWeek } from '../../useGamesWeek'
import config from '../../config'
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
  const { features } = useRoomFeatures('customer')
  const mini = miniGame(slug)
  if (mini && features.free_games === false) return <Navigate to="/customer/games" replace />
  if (mini) return <MiniGame game={mini} />
  const game = getLoungeGame(slug)
  if (!game) return <Navigate to="/customer/games" replace />
  return game.opensApart ? <GameApart game={game} /> : <GameInside game={game} />
}

// One of our own free games. It fills the screen and most are played with the phone on its side: on an
// upright phone the page itself is turned, so it also works with rotation lock on.
// It tells us its points (public/play/points.js) and we tell it what they are worth.
function MiniGame({ game }) {
  const frame = useRef(null)
  const { data, setWeek } = useGamesWeek()
  const note = data && menuNote(data.week)
  const show = useRef(() => {})
  show.current = (texts) => {
    const inside = frame.current?.contentWindow
    if (inside) inside.dispatchEvent(new inside.CustomEvent('p4p:note', { detail: texts }))
  }
  const latestNote = useRef(null)
  latestNote.current = note
  useEffect(() => { if (note) show.current({ menu: note }) }, [note])
  useEffect(() => {
    const { Levels, Runs, Run, Play } = config.REST_API.MiniGames
    const clock = playClock({ beat: (id, leaving) => requestMiniGames(Play(id), { method: 'PUT', keepalive: leaving }) })
    const begin = (body) => clock.start(requestMiniGames(Runs, { method: 'POST', body: JSON.stringify({ game: game.id, ...body }) }))
    const level = game.levels && levelGame({
      levels: () => requestMiniGames(Levels(game.id)),
      start: (number) => begin({ level: number }),
      report: (id, body) => requestMiniGames(Run(id), { method: 'PUT', body: JSON.stringify(body), keepalive: true }),
      onWeek: setWeek,
    })
    const run = gamePoints({
      start: () => begin(),
      report: (id, body, leaving) => requestMiniGames(Run(id), { method: 'PUT', body: JSON.stringify(body), keepalive: leaving }),
      show: (texts) => show.current(texts),
      onWeek: setWeek,
    })
    const leave = () => { run.leave(); clock.stop(true) }
    const listen = ({ detail }) => {
      if (['end', 'won', 'over'].includes(detail.type)) clock.stop()
      if (detail.type === 'ready') { if (latestNote.current) show.current({ menu: latestNote.current }) }
      else if (level && ['levels', 'level', 'won'].includes(detail.type)) level(detail)
      else if (game.daily) { if (detail.type === 'start') begin({ practice: true }).catch(() => {}) }
      else if (['start', 'points', 'end'].includes(detail.type)) run[detail.type](Number(detail.points) || 0)
    }
    window.addEventListener('p4p:game', listen)
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('p4p:game', listen)
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [game, setWeek])
  useEffect(() => { trackEvent('open_game', { game_name: game.name, where: 'mini' }) }, [game])
  const sideways = useMedia('(orientation: portrait) and (pointer: coarse)') && !game.upright
  // On touch screens it fills the screen already. The browser's own full screen would undo our
  // turn on an upright phone and stop the fight, so only computers get it.
  const touch = useMedia('(pointer: coarse)')
  return (
    <div className={`mini-game-page${sideways ? ' is-sideways' : ''}${game.upright ? ' is-upright' : ''}`}>
      <iframe ref={frame} src={game.play} title={`${game.name} game`} allow={touch ? "autoplay; fullscreen 'none'" : 'autoplay; fullscreen'} />
      <Link to="/customer/games" className="mini-game-back" aria-label="Back to games">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </Link>
    </div>
  )
}

// The game opens on its own page, from the Play button; the lounge chat stays here.
function GameApart({ game }) {
  const { features } = useRoomFeatures('customer')
  const loungeOn = isOn(features, 'game_lounge')
  return (
    <div className={`game-play-page is-apart${loungeOn ? ' lounge-open' : ''}`}>
      <header className="game-play-bar">
        <Link to="/customer/games" className="game-play-back" aria-label="Back to games">
          ←<span> Back to games</span>
        </Link>
        <h1>{game.name}</h1>
        <span className="game-play-live"><i aria-hidden="true" />Live</span>
      </header>
      <div className="game-play-body">
        <div className="game-play-start">
          <img src={game.image} width={game.size[0]} height={game.size[1]} alt="" />
          <a href={game.url} target="_blank" rel="noopener noreferrer" onClick={() => trackEvent('open_game', { game_name: game.name, where: 'lounge' })}>
            Play {game.name} <span aria-hidden="true">→</span>
          </a>
          <p>Opens on its own page.{loungeOn && ' Come back to chat.'}</p>
        </div>
        {loungeOn && <div className="game-play-lounge"><GameLounge game={game} visible /></div>}
      </div>
    </div>
  )
}

function GameInside({ game }) {
  useEffect(() => { trackEvent('open_game', { game_name: game.name, where: 'lounge' }) }, [game])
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
    <div className={`game-play-page${loungeOpen ? ' lounge-open' : ''}${maximized ? ' is-maximized' : ''}${landscape ? ' is-landscape' : ''}${sideways ? ' is-sideways' : ''}`}>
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
          <div className="game-play-lounge">
            <GameLounge
              game={game}
              visible={loungeOpen}
              onNewMessages={handleNewMessages}
              onClose={() => showLounge(false)}
              turned={sideways}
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
