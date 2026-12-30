import { useCallback, useEffect, useState } from 'react'
import { notifyAuditLogUpdated } from '../../auditEvents'
import config from '../../config'
import { niceUsPhone } from '../../gameroomRequest'
import { useRefreshes } from '../../live'
import { requestJson } from '../pages/GameCredit'
import { Icon } from './Icon'
import '../pages/SupervisorFeatures.css'
import './GameroomRequests.css'
import './PhoneChangeRequests.css'

// Players who asked for another phone number, on Members Approval. Nothing shows when nobody waits.

const API = config.REST_API.PhoneChanges
const LOOK_AGAIN = 60 * 1000
const deposits = (count) => (count ? `${count} deposit${count === 1 ? '' : 's'}` : 'no deposits')

function Request({ item, onDone }) {
  const [asking, setAsking] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const decide = async () => {
    setBusy(true)
    setError('')
    try {
      await requestJson(API.Answer(item.id, asking), 'supervisor', { method: 'POST' })
      notifyAuditLogUpdated()
      onDone(asking === 'approve' ? `${item.name} now logs in here with ${niceUsPhone(item.newPhone)}.` : `${item.name} keeps their old number.`)
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
      setAsking('')
    }
  }
  return (
    <li className="gr-request">
      <div className="gr-head">
        <b>{item.name}</b>
        <small>{item.mobileId ? `Mobile ID: ${item.mobileId} · ` : ''}{new Date(item.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
      </div>
      <dl className="pc-numbers">
        <div><dt>Old number</dt><dd>{niceUsPhone(item.oldPhone)}</dd><small>PayFe: {deposits(item.oldDeposits)}</small></div>
        <Icon name="arrowRight" />
        <div><dt>New number</dt><dd>{niceUsPhone(item.newPhone)}</dd><small>PayFe: {deposits(item.newDeposits)}</small></div>
      </dl>
      <p className="pc-proof"><Icon name="check" /> They typed their password and the code we texted to the new number.</p>
      {item.otherRooms > 0 && <p className="gr-none">They play in {item.otherRooms} more game room{item.otherRooms === 1 ? '' : 's'}. Each one decides for itself.</p>}
      {error && <p className="status-banner error" role="alert">{error}</p>}
      {asking ? (
        <div className={`room-ask${asking === 'reject' ? ' is-danger' : ''}`} role="group" aria-label={`Phone number of ${item.name}`}>
          <p>{asking === 'approve'
            ? <>Move everything <b>{item.name}</b> has in your game room to {niceUsPhone(item.newPhone)}? They log in here with it from now on. It cannot be changed again for 30 days.</>
            : <>Reject this? <b>{item.name}</b> keeps the old number in your game room and is told so.</>}</p>
          <div>
            <button type="button" className={`room-btn ${asking === 'approve' ? 'is-main' : 'is-danger'}`} disabled={busy} onClick={decide}>{busy ? 'One moment…' : asking === 'approve' ? 'Yes, change it' : 'Yes, reject'}</button>
            <button type="button" className="room-btn" disabled={busy} onClick={() => setAsking('')}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="gr-actions">
          <button type="button" className="room-btn is-main" onClick={() => setAsking('approve')}><Icon name="check" /> Approve</button>
          <button type="button" className="room-btn" onClick={() => setAsking('reject')}><Icon name="x" /> Reject</button>
        </div>
      )}
    </li>
  )
}

// `alone`: nothing else is on the page, so it says when there is nothing to do.
export function PhoneChangeRequests({ alone = false }) {
  const [waiting, setWaiting] = useState([])
  const [done, setDone] = useState('')
  const refreshes = useRefreshes()
  const load = useCallback(() => requestJson(API.List, 'supervisor').then((data) => setWaiting(data.waiting)).catch(() => { /* asked again in a minute */ }), [])
  useEffect(() => {
    load()
    const timer = window.setInterval(() => { if (!document.hidden) load() }, LOOK_AGAIN)
    return () => window.clearInterval(timer)
  }, [load, refreshes])
  if (!waiting.length && !done && !alone) return null
  return (
    <section className="gr-card pc-card rv-hides" id="phone-changes" aria-labelledby="phone-changes-title">
      <h2 id="phone-changes-title">New phone numbers {waiting.length > 0 && <span>{waiting.length}</span>}</h2>
      {done && <p className="status-banner success" role="status">{done}</p>}
      {!waiting.length && !done && <p className="gc-muted">Nobody asked for a new number.</p>}
      {waiting.length > 0 && <ul className="gr-list">{waiting.map((item) => <Request key={item.id} item={item} onDone={(text) => { setDone(text); load() }} />)}</ul>}
    </section>
  )
}
