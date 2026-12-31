import { Icon } from './Icon'
import './RoomTabs.css'

export function StaffSearch({ value, onChange, label }) {
  return (
    <div className="staff-search" role="search">
      <Icon name="search" />
      <input type="search" value={value} maxLength={80} placeholder={label} aria-label={label} autoComplete="off" enterKeyHint="search" onChange={(event) => onChange(event.target.value)} />
      {value && <button type="button" aria-label="Clear search" onClick={() => onChange('')}><Icon name="x" /></button>}
    </div>
  )
}
