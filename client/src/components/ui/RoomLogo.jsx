import { useState } from 'react'
import config from '../../config'
import './RoomLogo.css'

// A game room's own logo, chosen by its owner. Until there is one (or if it cannot load),
// whatever is inside shows instead.
export function RoomLogo({ gameRoomId, version, className = '', children = null }) {
  const [failed, setFailed] = useState('')
  if (!version || failed === version) return children
  return (
    <span className={`room-logo ${className}`} aria-hidden="true">
      <img src={config.REST_API.RoomLogo.Image(gameRoomId, version)} alt="" onError={() => setFailed(version)} />
    </span>
  )
}
