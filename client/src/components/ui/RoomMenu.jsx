import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Icon } from './Icon'
import { TopbarPanel } from './TopbarPanel'
import { RoomSearch } from './RoomSearch'
import { findRooms, needsRoomSearch } from '../../roomChoice'
import './GameRoomSwitcher.css'

// The name of the open game room in the top bar; a tap lists the other rooms. Players use it
// for their own rooms, the platform owner for every room.
export function RoomMenu({ rooms, currentId, label, tag, onOpen, footer }) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const wrapRef = useRef(null)

  useEffect(() => { setOpen(false) }, [pathname])

  useEffect(() => {
    if (!open) return undefined
    setSearch('')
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

  const current = rooms.find((room) => room.id === currentId)
  if (!current) return null
  const searchable = needsRoomSearch(rooms)
  const shown = searchable ? findRooms(rooms, search) : rooms

  const openRoom = async (room) => {
    if (room.id === currentId) {
      setOpen(false)
      return
    }
    setBusyId(room.id)
    setError('')
    try {
      await onOpen(room.id)
    } catch (switchError) {
      setError(switchError.message)
      setBusyId(null)
    }
  }

  return (
    <div className={`game-room-switcher${tag ? ' has-tag' : ''}`} ref={wrapRef}>
      <button
        type="button"
        className="game-room-switcher-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Game room: ${current.name}. Switch game room`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="game-room-switcher-name">{tag && <small>{tag}</small>}{current.name}</span>
        <Icon name="chevron-down" />
      </button>
      {open && (
        <TopbarPanel className="game-room-switcher-menu" role="menu" aria-label={label}>
          <div className="topbar-panel-head">{label}</div>
          {searchable && <RoomSearch value={search} onChange={setSearch} />}
          <div className="topbar-panel-list game-room-switcher-list">
          {shown.length === 0 && <p className="room-search-none" role="status">No game room found.</p>}
          {shown.map((room) => (
            <button
              type="button"
              role="menuitem"
              key={room.id}
              className={`game-room-switcher-item${room.id === currentId ? ' is-current' : ''}`}
              onClick={() => openRoom(room)}
              disabled={busyId !== null}
            >
              <span className="game-room-switcher-item-name">{room.name}</span>
              <span className="game-room-switcher-item-id">Game room ID: {room.roomCode}</span>
              <span className="game-room-switcher-item-note">
                {busyId === room.id ? 'Opening…' : [room.id === currentId && 'Open now', room.note].filter(Boolean).join(' · ')}
              </span>
              {room.id === currentId && <Icon name="check" />}
            </button>
          ))}
          </div>
          {error && <p className="game-room-switcher-error" role="alert">{error}</p>}
          {footer?.(() => setOpen(false))}
        </TopbarPanel>
      )}
    </div>
  )
}

export default RoomMenu
