import { useEffect, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { useRoomFeatures } from '../../roomFeatures'
import { requestJson } from '../pages/GameCredit'
import { Icon } from './Icon'
import { Popup } from './Popup'
import { formatPhone } from './SupervisorCustomerDirectory'
import './AddPoints.css'
import './AssignRoom.css'

function AddGameRoomPopup({ phone, name, onClose }) {
  const url = config.REST_API.RoomAssign(phone)
  const [rooms, setRooms] = useState(null)
  const [chosen, setChosen] = useState(null)
  const [ids, setIds] = useState({ mobileId: '', playerId: '' })
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(false)
  const [message, setMessage] = useState({ text: '', bad: false })
  useEffect(() => {
    requestJson(url, 'supervisor').then((data) => setRooms(data.rooms)).catch((problem) => setMessage({ text: problem.message, bad: true }))
  }, [url])

  const open = rooms?.filter((room) => room.member !== 'approved')
  const room = open?.find((item) => item.id === chosen)
  const ready = room && ids.mobileId.trim() && /^\d{1,19}$/.test(ids.playerId)
  const choose = (item) => {
    setChosen(item.id)
    setIds({ mobileId: item.mobileId, playerId: item.playerId })
    setMessage({ text: '', bad: false })
  }
  const add = async (event) => {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    try {
      const data = await requestJson(url, 'supervisor', { method: 'POST', body: JSON.stringify({ roomId: room.id, keep: true, ...ids }) })
      setRooms(data.rooms)
      setChosen(null)
      setAdded(true)
      setMessage({ text: `${name} is in ${room.name} now.`, bad: false })
      notifyAuditLogUpdated()
    } catch (problem) {
      setMessage({ text: problem.message, bad: true })
    } finally {
      setBusy(false)
    }
  }
  const type = (key, clean = (value) => value) => (event) => setIds((now) => ({ ...now, [key]: clean(event.target.value) }))

  return (
    <Popup className="add-points assign-room" labelledBy="add-room-title" onClose={() => onClose(added)}>
      <h2 id="add-room-title">Add game room</h2>
      <p className="ap-who"><b>{name}</b><span>{formatPhone(phone)}</span></p>
      {!rooms && !message.text && <p className="ar-note">Loading…</p>}
      {open?.length === 0 && <p className="ar-note">They are in every game room.</p>}
      {open?.length > 0 && (
        <form onSubmit={add}>
          <fieldset className="ar-rooms" disabled={busy}>
            <legend>Points stay in the game rooms they have now.</legend>
            {open.map((item) => (
              <label key={item.id} className={chosen === item.id ? 'is-on' : ''}>
                <input type="radio" name="add-room" checked={chosen === item.id} disabled={item.frozen} onChange={() => choose(item)} />
                <span><b>{item.name}</b><small>{item.frozen ? 'Frozen' : item.member ? 'Waiting for approval' : 'Not in this game room'}</small></span>
              </label>
            ))}
          </fieldset>
          {room && (
            <div className="ar-ids">
              <label>Mobile ID there<input value={ids.mobileId} maxLength={64} autoComplete="off" autoCapitalize="off" onChange={type('mobileId')} /></label>
              <label>Player ID there<input value={ids.playerId} maxLength={19} inputMode="numeric" autoComplete="off" onChange={type('playerId', (value) => value.replace(/\D/g, ''))} /></label>
            </div>
          )}
          {room && <button type="submit" className="ap-add" disabled={!ready || busy}>{busy ? 'Saving…' : `Add ${room.name}`}</button>}
        </form>
      )}
      <p className={`ap-message${message.bad ? ' is-bad' : ''}`} role="status">{message.text}</p>
    </Popup>
  )
}

// Puts a player in one more game room, without moving anything. Only for the grandmaster (the server refuses everybody else).
export function AddGameRoom({ phone, name, className = 'ap-open', onDone }) {
  const { platformOwner } = useRoomFeatures('supervisor')
  const [open, setOpen] = useState(false)
  if (!platformOwner) return null
  const close = (added) => {
    setOpen(false)
    if (!added) return
    notifyCustomerStatusUpdated()
    onDone?.()
  }
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}><Icon name="plus" /> Add game room</button>
      {open && <AddGameRoomPopup phone={phone} name={name} onClose={close} />}
    </>
  )
}
