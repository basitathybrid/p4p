import { useEffect, useState } from 'react'
import { lookUpGameRoom } from '../../gameRooms'
import { cleanRoomCode } from '../../roomCode'
import { Icon } from './Icon'
import './RoomChoice.css'

const NOTHING = { room: null, notFound: false, failed: false, chosen: false }

// Looks up the game room as soon as its full ID is there. The player then taps its name:
// only `chosen` lets a form go on, and changing the number asks for the tap again.
export function useRoomChoice(roomCode) {
  const [state, setState] = useState(NOTHING)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const code = cleanRoomCode(roomCode)
    setState(NOTHING)
    if (!code) return undefined
    let active = true
    const timer = setTimeout(() => {
      lookUpGameRoom(code)
        .then((room) => { if (active) setState({ ...NOTHING, room, notFound: !room }) })
        .catch(() => { if (active) setState({ ...NOTHING, failed: true }) })
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [roomCode, attempt])

  return {
    ...state,
    choose: () => setState((current) => (current.room ? { ...current, chosen: true } : current)),
    retry: () => setAttempt((current) => current + 1),
  }
}

export function RoomChoice({ choice, missing = false }) {
  const { room, chosen, choose } = choice
  if (!room) return null
  return (
    <button type="button" className={`room-choice${chosen ? ' is-chosen' : ''}${missing && !chosen ? ' is-missing' : ''}`} aria-pressed={chosen} onClick={choose}>
      <span className="room-choice-text">
        <strong>{room.name}</strong>
        <small>{chosen ? 'You are joining this game room' : 'Tap to choose this game room'}</small>
      </span>
      <span className="room-choice-tick" aria-hidden="true">{chosen && <Icon name="check" />}</span>
    </button>
  )
}
