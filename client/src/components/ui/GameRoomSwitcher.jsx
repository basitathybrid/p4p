import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import config from '../../config'
import { useRemembered } from '../../useRemembered'
import { Icon } from './Icon'
import { TopbarPanel } from './TopbarPanel'
import { ROOM_STATUS_LABELS, switchGameRoom } from '../../gameRooms'
import './GameRoomSwitcher.css'

// The name of the game room the player has open, at the top of every player page. A tap
// lists their other rooms (with any still waiting for approval) and "Add Gameroom".
export function GameRoomSwitcher() {
  const { pathname } = useLocation()
  const [{ rooms, currentId }, setMine] = useRemembered('gameRooms', { rooms: [], currentId: null })
  const [open, setOpen] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const wrapRef = useRef(null)

  useEffect(() => {
    const token = localStorage.getItem('p4p_customer_token')
    if (!token) return undefined
    const controller = new AbortController()
    fetch(config.REST_API.GameRooms.Mine, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return
        setMine({ rooms: data.gameRooms || [], currentId: data.gameRoomId })
      })
      .catch(() => {})
    return () => controller.abort()
    // Again on every page: a room may have been added or approved.
  }, [pathname, setMine])

  useEffect(() => { setOpen(false) }, [pathname])

  useEffect(() => {
    if (!open) return undefined
    const close = (event) => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !wrapRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const current = rooms.find((room) => room.gameRoomId === currentId)
  if (!current) return null

  const openRoom = async (room) => {
    if (room.gameRoomId === currentId) {
      setOpen(false)
      return
    }
    setBusyId(room.gameRoomId)
    setError('')
    try {
      await switchGameRoom(room.gameRoomId)
    } catch (switchError) {
      setError(switchError.message)
      setBusyId(null)
    }
  }

  return (
    <div className="game-room-switcher" ref={wrapRef}>
      <button
        type="button"
        className="game-room-switcher-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Game room: ${current.name}. Switch game room`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="game-room-switcher-name">{current.name}</span>
        <Icon name="chevron-down" />
      </button>
      {open && (
        <TopbarPanel className="game-room-switcher-menu" role="menu" aria-label="Your game rooms">
          <div className="topbar-panel-head">Your game rooms</div>
          <div className="topbar-panel-list game-room-switcher-list">
          {rooms.filter((room) => room.status !== 'rejected').map((room) => (
            <button
              type="button"
              role="menuitem"
              key={room.gameRoomId}
              className={`game-room-switcher-item${room.gameRoomId === currentId ? ' is-current' : ''}`}
              onClick={() => openRoom(room)}
              disabled={busyId !== null}
            >
              <span className="game-room-switcher-item-name">{room.name}</span>
              <span className="game-room-switcher-item-id">Game room ID: {room.roomCode}</span>
              <span className="game-room-switcher-item-note">
                {busyId === room.gameRoomId ? 'Opening…' : room.gameRoomId === currentId ? 'Open now' : ROOM_STATUS_LABELS[room.status]}
              </span>
              {room.gameRoomId === currentId && <Icon name="check" />}
            </button>
          ))}
          </div>
          {error && <p className="game-room-switcher-error" role="alert">{error}</p>}
          <Link to="/customer/join-room" role="menuitem" className="game-room-switcher-join" onClick={() => setOpen(false)}>
            <Icon name="plus" /> Add Gameroom
          </Link>
        </TopbarPanel>
      )}
    </div>
  )
}

export default GameRoomSwitcher
