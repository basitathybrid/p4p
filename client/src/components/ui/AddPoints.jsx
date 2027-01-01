import { useEffect, useRef, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { useRoomFeatures } from '../../roomFeatures'
import { Icon } from './Icon'
import { Popup } from './Popup'
import './AddPoints.css'

const number = (value) => Number(value || 0).toLocaleString('en-US')
const pointsText = (value) => `${number(value)} ${Number(value) === 1 ? 'point' : 'points'}`
const dayText = (at) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: EASTERN_TIME_ZONE })
const newKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`

async function request(url, body) {
  const response = await fetch(url, {
    cache: 'no-store', method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${localStorage.getItem('p4p_supervisor_token')}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

function AddPointsPopup({ phone, name, onClose }) {
  const url = config.REST_API.ManualPoints(phone)
  const [data, setData] = useState(null)
  const [points, setPoints] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ text: '', bad: false })
  // Kept until the points are really added, so a retry after a bad connection never counts twice.
  const key = useRef(newKey())
  useEffect(() => { request(url).then(setData).catch((problem) => setMessage({ text: problem.message, bad: true })) }, [url])

  const amount = Number(points)
  const ready = data && !busy && Number.isSafeInteger(amount) && amount > 0 && amount <= data.most
  const run = async (path, body, done) => {
    setBusy(true)
    setMessage({ text: '', bad: false })
    try {
      setData(await request(`${url}${path}`, body))
      setMessage({ text: done, bad: false })
      notifyAuditLogUpdated()
      return true
    } catch (problem) {
      setMessage({ text: problem.message, bad: true })
      return false
    } finally {
      setBusy(false)
    }
  }
  const add = async (event) => {
    event.preventDefault()
    if (!ready || !(await run('', { points: amount, note, key: key.current }, `${pointsText(amount)} added.`))) return
    key.current = newKey()
    setPoints('')
    setNote('')
  }
  const change = (setter, clean = (value) => value) => (event) => { key.current = newKey(); setter(clean(event.target.value)) }

  return (
    <Popup className="add-points" labelledBy="add-points-title" onClose={onClose}>
      <h2 id="add-points-title">Add points</h2>
      <p className="ap-who"><b>{name}</b>{data && <span>Has {pointsText(data.available)} now</span>}</p>
      <form onSubmit={add}>
        <label>Points<input inputMode="numeric" autoComplete="off" placeholder="500" value={points} maxLength={9} onChange={change(setPoints, (value) => value.replace(/\D/g, ''))} /></label>
        <p className="ap-worth">{data && amount > data.most ? `Up to ${number(data.most)} points at once` : data ? `${number(amount)} points = $${(amount / data.pointsPerDollar).toFixed(2)}` : ' '}</p>
        <label>Reason, the player sees it <small>(optional)</small><input value={note} maxLength={120} autoComplete="off" placeholder="Happy Hour points" onChange={change(setNote)} /></label>
        <button type="submit" className="ap-add" disabled={!ready}>{busy ? 'Saving…' : ready ? `Add ${pointsText(amount)}` : 'Add points'}</button>
      </form>
      <p className={`ap-message${message.bad ? ' is-bad' : ''}`} role="status">{message.text}</p>
      {data?.given.length > 0 && (
        <div className="ap-list">
          <h3>Added before</h3>
          <ul>{data.given.map((gift) => (
            <li key={gift.id} className={gift.takenBack ? 'is-back' : ''}>
              <span><b>{pointsText(gift.points)}</b><small>{[dayText(gift.at), gift.by, gift.note].filter(Boolean).join(' · ')}</small></span>
              {gift.takenBack ? <em>Taken back</em> : <button type="button" disabled={busy} aria-label={`Take back ${pointsText(gift.points)}`} onClick={() => run(`/${gift.id}/take-back`, {}, `${pointsText(gift.points)} taken back.`)}>Take back</button>}
            </li>
          ))}</ul>
        </div>
      )}
    </Popup>
  )
}

// In a player's record, only for the grandmaster (the server refuses everybody else).
export function AddPoints({ phone, name }) {
  const { platformOwner } = useRoomFeatures('supervisor')
  const [open, setOpen] = useState(false)
  if (!platformOwner) return null
  return (
    <>
      <button type="button" className="ap-open" aria-haspopup="dialog" onClick={() => setOpen(true)}><Icon name="gift" /> Add points</button>
      {open && <AddPointsPopup phone={phone} name={name} onClose={() => setOpen(false)} />}
    </>
  )
}
