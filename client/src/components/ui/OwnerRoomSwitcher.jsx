import { Link } from 'react-router-dom'
import { openOwnerRoom, useOwnerRooms } from '../../ownerRooms'
import { Icon } from './Icon'
import { RoomMenu } from './RoomMenu'

// At the top of the platform owner's pages: the room they are working in, and all the others.
export function OwnerRoomSwitcher() {
  const { rooms, currentId } = useOwnerRooms(true)
  return (
    <RoomMenu
      label="Your game rooms"
      tag="Platform Owner"
      currentId={currentId}
      rooms={rooms.map((room) => ({ ...room, note: room.deleteAfter ? 'Being deleted' : room.isActive ? '' : 'Frozen' }))}
      onOpen={openOwnerRoom}
      footer={(close) => (
        <Link to="/supervisor/features" role="menuitem" className="game-room-switcher-join" onClick={close}>
          <Icon name="settings" /> Manage game rooms
        </Link>
      )}
    />
  )
}

export default OwnerRoomSwitcher
