import { Icon } from './Icon'
import './RoomSearch.css'

// The search box above a long list of game rooms.
export function RoomSearch({ value, onChange }) {
  return (
    <label className="room-search">
      <Icon name="search" />
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder="Search name or ID" aria-label="Search your game rooms by name or ID" autoComplete="off" enterKeyHint="search" />
    </label>
  )
}
