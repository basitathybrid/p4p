import { useEffect, useRef, useState } from 'react'
import './RoomTabs.css'

const shownCount = (count) => (count > 999 ? '999+' : count)

// The game rooms a staff member may open, as chips to swipe through. Nothing for staff with one room.
export function RoomTabs({ rooms, value, onChoose, withAll = true, total = null, hint }) {
  const row = useRef(null)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const box = row.current
    if (!box) return undefined
    const look = () => setWide(box.scrollWidth > box.clientWidth + 2)
    look()
    const watcher = new ResizeObserver(look)
    watcher.observe(box)
    return () => watcher.disconnect()
  }, [rooms])
  // The open room is always in view; only the row moves, never the page.
  useEffect(() => {
    const box = row.current
    const chip = box?.querySelector('[aria-pressed="true"]')
    if (!chip) return
    const end = chip.offsetLeft + chip.offsetWidth
    if (chip.offsetLeft < box.scrollLeft || end > box.scrollLeft + box.clientWidth) box.scrollLeft = chip.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2
  }, [value, rooms.length])
  if (rooms.length < 2) return null
  const all = rooms.reduce((sum, room) => sum + (room.count || 0), 0)
  const chips = withAll ? [{ id: 'all', name: 'All rooms', count: all }, ...rooms] : rooms
  return (
    <section className="room-tabs" aria-label="Gamerooms">
      <div className="room-tabs-head"><h2>Gamerooms</h2>{total && <span className="room-tabs-total">{total(all)}</span>}</div>
      <div className="room-tabs-row" ref={row}>
        {chips.map((room) => (
          <button key={room.id} type="button" aria-pressed={value === room.id} onClick={() => onChoose(room.id)}>
            <span>{room.name}</span>{withAll && <b>{shownCount(room.count || 0)}</b>}
          </button>
        ))}
      </div>
      {(hint || wide) && <p className="room-tabs-hint">{[hint, wide && 'Swipe for more'].filter(Boolean).join(' • ')}</p>}
    </section>
  )
}
