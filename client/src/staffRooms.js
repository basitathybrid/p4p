// Game Credit and the messenger can show more than one game room: all of them to a grandmaster, their own
// and the assigned ones to a supervisor (server/staffRooms.js decides). The room goes into the address.
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStaffRemembered } from './staffMemory.js'

export const inRoom = (url, room) => (room ? `${url}${url.includes('?') ? '&' : '?'}room=${encodeURIComponent(room)}` : url)

// The room to show: the one asked for, or the person's own when that one is not theirs (any more).
export function pickRoom(rooms, asked, own, withAll = true) {
  if (withAll && asked === 'all' && rooms.length > 1) return 'all'
  return rooms.some((room) => room.id === Number(asked)) ? Number(asked) : own
}

// `load` gives { rooms: [{ id, name, live, count }], ownRoomId, title }. An alert's address (?room=3) wins over
// the room that was open last.
export function useStaffRooms(role, key, load) {
  const [data, setData] = useStaffRemembered(role, `${key}-rooms`)
  const [chosen, setChosen] = useStaffRemembered(role, `${key}-room`)
  const [address, setAddress] = useSearchParams()
  const [error, setError] = useState('')
  const linked = address.get('room')
  useEffect(() => {
    if (!linked) return
    setChosen(linked)
    setAddress((now) => { const next = new URLSearchParams(now); next.delete('room'); return next }, { replace: true })
  }, [linked, setAddress, setChosen])
  const reload = useCallback(() => load().then((next) => { setData(next); setError('') }).catch((problem) => setError(problem.message)), [load, setData])
  useEffect(() => { reload() }, [reload])
  const rooms = data?.rooms || []
  return { ready: Boolean(data), error, title: data?.title || '', rooms, ownRoomId: data?.ownRoomId, asked: linked || chosen, choose: setChosen, reload }
}
