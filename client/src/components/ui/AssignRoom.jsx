import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { assignPlan } from '../../assignRoom'
import { useOwnerRooms } from '../../ownerRooms'
import { formatMoney, formatPoints } from '../../promos'
import { useRoomFeatures } from '../../roomFeatures'
import { requestJson } from '../pages/GameCredit'
import { Icon } from './Icon'
import { Popup } from './Popup'
import { formatPhone } from './SupervisorCustomerDirectory'
import './AddPoints.css'
import './AssignRoom.css'

const worth = (points, money) => `${formatPoints(points)} ${points === 1 ? 'point' : 'points'} (${formatMoney(money)})`
const stateOf = (room) => (room.member === 'approved' ? `${room.tier} · ${worth(room.points, room.worth)}` : room.member ? 'Waiting for approval' : 'Not in this game room')

// The grandmaster puts a player in a game room; what they have elsewhere comes along, and then
// the other account can be deleted (server/roomAssign.js).
function AssignRoomPopup({ phone, name, onClose }) {
  const url = config.REST_API.RoomAssign(phone)
  const { currentId } = useOwnerRooms(true)
  const [rooms, setRooms] = useState(null)
  const [chosen, setChosen] = useState(null)
  const [ids, setIds] = useState({ mobileId: '', playerId: '' })
  const [asked, setAsked] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ text: '', bad: false })
  const changed = useRef(null)
  const load = useCallback(() => requestJson(url, 'supervisor').then((data) => setRooms(data.rooms)).catch((problem) => setMessage({ text: problem.message, bad: true })), [url])
  useEffect(() => { load() }, [load])

  const plan = rooms && chosen !== null ? assignPlan(rooms, chosen, ids) : null
  const choose = (room) => {
    setChosen(room.id)
    setIds({ mobileId: room.mobileId, playerId: room.playerId })
    setAsked(null)
    setMessage({ text: '', bad: false })
  }
  const run = async (path, options, done, gone) => {
    setBusy(true)
    setMessage({ text: '', bad: false })
    try {
      const data = await requestJson(`${url}${path}`, 'supervisor', options)
      setRooms(data.rooms)
      setMessage({ text: done(data), bad: false })
      changed.current = [...(changed.current || []), ...(gone ? [gone] : [])]
      notifyAuditLogUpdated()
    } catch (problem) {
      setMessage({ text: problem.message, bad: true })
      load() // what is shown may be out of date
    } finally {
      setAsked(null)
      setBusy(false)
    }
  }
  const assign = (event) => {
    event.preventDefault()
    if (!plan?.ready || busy) return
    run('', { method: 'POST', body: JSON.stringify({ roomId: chosen, ...(plan.needsIds ? ids : {}) }) },
      (data) => `${name} is in ${plan.room.name} now.${data.moved ? ` ${formatPoints(data.moved)} points moved along.` : ''}${data.tier ? ` Their tier is ${data.tier}.` : ''}`)
  }
  const remove = (room) => run(`/rooms/${room.id}`, { method: 'DELETE' }, () => `The account in ${room.name} is deleted.`, room.id)
  const type = (key, clean = (value) => value) => (event) => setIds((now) => ({ ...now, [key]: clean(event.target.value) }))

  return (
    <Popup className="add-points assign-room" labelledBy="assign-room-title" onClose={() => onClose(changed.current, currentId)}>
      <h2 id="assign-room-title">Assign game room</h2>
      <p className="ap-who"><b>{name}</b><span>{formatPhone(phone)}</span></p>
      {!rooms && !message.text && <p className="ar-note">Loading…</p>}
      {rooms && (
        <form onSubmit={assign}>
          <fieldset className="ar-rooms" disabled={busy}>
            <legend>Choose their game room</legend>
            {rooms.map((room) => (
              <label key={room.id} className={chosen === room.id ? 'is-on' : ''}>
                <input type="radio" name="assign-room" checked={chosen === room.id} disabled={room.frozen} onChange={() => choose(room)} />
                <span><b>{room.name}</b><small>{room.frozen ? 'Frozen' : stateOf(room)}</small></span>
              </label>
            ))}
          </fieldset>
          {plan?.needsIds && (
            <div className="ar-ids">
              <label>Mobile ID there<input value={ids.mobileId} maxLength={64} autoComplete="off" autoCapitalize="off" onChange={type('mobileId')} /></label>
              <label>Player ID there<input value={ids.playerId} maxLength={19} inputMode="numeric" autoComplete="off" onChange={type('playerId', (value) => value.replace(/\D/g, ''))} /></label>
            </div>
          )}
          {plan?.held && <p className="ar-note is-warn">A claim of {formatPoints(plan.held.held)} points is waiting in {plan.held.name}. Finish it first.</p>}
          {plan?.brings && !plan.held && <p className="ar-note">{plan.brings}</p>}
          {plan?.toDo && <button type="submit" className="ap-add" disabled={!plan.ready || busy}>{busy && !asked ? 'Saving…' : `Assign ${plan.room.name}`}</button>}
        </form>
      )}
      <p className={`ap-message${message.bad ? ' is-bad' : ''}`} role="status">{message.text}</p>
      {plan?.others.length > 0 && (
        <div className="ap-list ar-others">
          <h3>Other {plan.others.length === 1 ? 'account' : 'accounts'}</h3>
          {plan.others.map((room) => (
            <div key={room.id} className="ar-other">
              <p><b>{room.name}</b><small>{stateOf(room)}</small></p>
              {asked === room.id ? (
                <div className="ar-sure" role="alert">
                  <p>Delete the account in {room.name}? {room.points > 0 && <b>{worth(room.points, room.worth)} will be lost. </b>}Its deposits, claims and chats go too. This cannot be undone.</p>
                  <button type="button" className="is-delete" disabled={busy} onClick={() => remove(room)}>{busy ? 'Deleting…' : 'Yes, delete'}</button>
                  <button type="button" disabled={busy} onClick={() => setAsked(null)}>Keep it</button>
                </div>
              ) : <button type="button" disabled={busy || room.held > 0} onClick={() => setAsked(room.id)}>Delete other account</button>}
            </div>
          ))}
        </div>
      )}
      {plan?.done && <p className="ar-note">{plan.room.name} is their only game room. Nothing else to do.</p>}
    </Popup>
  )
}

// Only for the grandmaster (the server refuses everybody else).
export function AssignRoom({ phone, name, className = 'ap-open', onDone, onGone }) {
  const { platformOwner } = useRoomFeatures('supervisor')
  const [open, setOpen] = useState(false)
  if (!platformOwner) return null
  // The page behind follows only now: it may show the very account that was deleted here.
  const close = (gone, currentId) => {
    setOpen(false)
    if (!gone) return
    if (gone.includes(currentId) && onGone) { onGone(); return }
    notifyCustomerStatusUpdated()
    onDone?.()
  }
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}><Icon name="home" /> Assign game room</button>
      {open && <AssignRoomPopup phone={phone} name={name} onClose={close} />}
    </>
  )
}
