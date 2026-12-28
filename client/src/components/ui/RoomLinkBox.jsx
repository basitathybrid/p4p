import { useEffect, useState } from 'react'
import config from '../../config'
import { Icon } from './Icon'
import './RoomLinkBox.css'

// The player sign-up link for a game room, with a Copy button. Players who open it land on
// sign-up with the room already filled in.
export function roomLinkFor(roomCode) {
  return `${window.location.origin}/r/${roomCode}`
}

// `compact` shows the button as a small icon.
export function CopyLink({ link, label = 'Copy link', compact = false }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      // Older browsers: select the text so it can be copied by hand.
      window.prompt('Copy this link:', link)
      return
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }
  return (
    <span className={`room-link-copy${compact ? ' is-compact' : ''}`}>
      <code>{link}</code>
      {compact
        ? <button type="button" className={copied ? 'is-copied' : undefined} onClick={copy} aria-label={copied ? 'Copied' : label}><Icon name={copied ? 'check' : 'copy'} /></button>
        : <button type="button" className="secondary-btn" onClick={copy} aria-live="polite">{copied ? 'Copied' : label}</button>}
    </span>
  )
}

// Shown to a room's master supervisor only; renders nothing for anyone else.
export function RoomLinkBox() {
  const [room, setRoom] = useState(null)

  useEffect(() => {
    const token = window.localStorage.getItem('p4p_supervisor_token')
    if (!token) return undefined
    const controller = new AbortController()
    fetch(config.REST_API.Staff.RoomLink, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => { if (data?.room) setRoom(data.room) })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  if (!room) return null
  return (
    <section className="room-link-box" aria-labelledby="room-link-title">
      <div>
        <h2 id="room-link-title">Your player sign-up link</h2>
        <p>Share this with players who want to join {room.name}. It opens sign-up with your game room ID ({room.roomCode}) already filled in.</p>
      </div>
      <CopyLink link={roomLinkFor(room.roomCode)} />
    </section>
  )
}
