import { useEffect, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { useRoomFeatures } from '../../roomFeatures'
import { requestJson } from '../pages/GameCredit'
import { Icon } from './Icon'
import { Popup } from './Popup'
import { formatPhone } from './SupervisorCustomerDirectory'
import './AddPoints.css'
import './BanPlayer.css'

const API = config.REST_API.InactiveAccounts

// Bans a phone number from every game room, or lifts the ban (server/bans.js). Without a `phone` it asks for one.
export function BanPopup({ phone: known, name, banned, onDone, onClose }) {
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const phone = known || typed.replace(/\D/g, '')
  const ready = Boolean(known) || /^1?\d{10}$/.test(phone)
  const send = async (event) => {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      const data = await requestJson(banned ? API.Unban(phone) : API.Ban(phone), 'supervisor', { method: 'POST', ...(banned ? {} : { body: JSON.stringify({ reason }) }) })
      notifyAuditLogUpdated()
      onDone(data)
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }
  return (
    <Popup className="add-points ban-player" labelledBy="ban-player-title" onClose={onClose}>
      <h2 id="ban-player-title">{banned ? 'Lift the ban' : 'Ban this number'}</h2>
      {known && <p className="ap-who"><b>{name || 'No account'}</b><span>{formatPhone(known)}</span></p>}
      <form onSubmit={send}>
        {!known && <label>Phone number<input value={typed} type="tel" inputMode="tel" maxLength={20} autoComplete="off" placeholder="(555) 555-5555" onChange={(event) => setTyped(event.target.value)} /></label>}
        {banned
          ? <p className="ban-what">This number can sign in and sign up again. The player gets back their game rooms, points and tier.</p>
          : (
            <>
              <ul className="ban-what">
                <li>They are signed out now and can’t sign in to any game room.</li>
                <li>Nobody can sign up with this number again.</li>
                <li>Claims that are waiting are rejected.</li>
                <li>You can lift the ban later. Nothing is deleted.</li>
              </ul>
              <label>Reason <small>optional, the player does not see it</small><input value={reason} maxLength={255} autoComplete="off" onChange={(event) => setReason(event.target.value)} /></label>
            </>
          )}
        <button type="submit" className={`ap-add${banned ? '' : ' is-ban'}`} disabled={!ready || busy}>{busy ? 'Saving…' : banned ? 'Yes, lift the ban' : 'Yes, ban this number'}</button>
      </form>
      <p className={`ap-message${error ? ' is-bad' : ''}`} role="status">{error}</p>
    </Popup>
  )
}

// The button in a player's record. Only for the grandmaster (the server refuses everybody else).
export function BanPlayer({ phone, name }) {
  const { platformOwner } = useRoomFeatures('supervisor')
  const [banned, setBanned] = useState(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!platformOwner) return undefined
    let here = true
    requestJson(API.IsBanned(phone), 'supervisor').then((data) => { if (here) setBanned(data.banned) }).catch(() => {})
    return () => { here = false }
  }, [platformOwner, phone])
  if (!platformOwner || banned === null) return null
  const done = (data) => {
    setOpen(false)
    setBanned(data.banned)
    notifyCustomerStatusUpdated()
  }
  return (
    <>
      <button type="button" className="ap-open ban-open" aria-haspopup="dialog" onClick={() => setOpen(true)}><Icon name="lock" /> {banned ? 'Banned: lift the ban' : 'Ban number'}</button>
      {open && <BanPopup phone={phone} name={name} banned={banned} onDone={done} onClose={() => setOpen(false)} />}
    </>
  )
}
