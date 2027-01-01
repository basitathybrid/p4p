import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import config from '../../config'
import { useRemembered } from '../../useRemembered'
import { Icon } from './Icon'
import { RoomMenu } from './RoomMenu'
import { ROOM_STATUS_LABELS, switchGameRoom } from '../../gameRooms'
import { useRefreshes } from '../../live'
import { mayAddRoom } from '../../doubleAccounts'

// The name of the game room the player has open, at the top of every player page. A tap
// lists their other rooms (with any still waiting for approval), and "Add Gameroom" if no room has them.
export function GameRoomSwitcher() {
  const { pathname } = useLocation()
  const [{ rooms, currentId }, setMine] = useRemembered('gameRooms', { rooms: [], currentId: null })
  const refreshes = useRefreshes()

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
  }, [pathname, setMine, refreshes])

  return (
    <RoomMenu
      label="Your game rooms"
      currentId={currentId}
      rooms={rooms
        .filter((room) => room.status !== 'rejected' || room.gameRoomId === currentId)
        .map((room) => ({ id: room.gameRoomId, name: room.name, roomCode: room.roomCode, note: room.gameRoomId === currentId ? '' : ROOM_STATUS_LABELS[room.status] }))}
      onOpen={switchGameRoom}
      footer={(close) => rooms.length > 0 && mayAddRoom(rooms) && (
        <Link to="/customer/join-room" role="menuitem" className="game-room-switcher-join" onClick={close}>
          <Icon name="plus" /> Add Gameroom
        </Link>
      )}
    />
  )
}

export default GameRoomSwitcher
