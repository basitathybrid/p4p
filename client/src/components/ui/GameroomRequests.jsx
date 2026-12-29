import { useCallback, useEffect, useState } from 'react'
import { notifyAuditLogUpdated } from '../../auditEvents'
import config from '../../config'
import { niceUsPhone } from '../../gameroomRequest'
import { Icon } from './Icon'
import './GameroomRequests.css'

// Gamerooms that asked to join from the home page, on the platform owner's Game Room Features page.

const API = config.REST_API.GameroomRequests
const LOOK_AGAIN = 60 * 1000

async function request(url, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${window.localStorage.getItem('p4p_supervisor_token')}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Something went wrong. Please try again.'), { code: data?.code })
  return data
}

const when = (at) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// The picture of their system number. Private, so it is fetched with the sign-in; a tap makes it big.
function Proof({ item }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [big, setBig] = useState(false)
  useEffect(() => {
    let shown = ''
    const controller = new AbortController()
    fetch(API.Proof(item.id), { cache: 'no-store', signal: controller.signal, headers: { Authorization: `Bearer ${window.localStorage.getItem('p4p_supervisor_token')}` } })
      .then((response) => { if (!response.ok) throw new Error(); return response.blob() })
      .then((blob) => { if (!controller.signal.aborted) { shown = URL.createObjectURL(blob); setUrl(shown) } })
      .catch(() => { if (!controller.signal.aborted) setError('The proof picture could not be loaded.') })
    return () => { controller.abort(); if (shown) URL.revokeObjectURL(shown) }
  }, [item.id])
  if (error) return <p className="gr-none">{error}</p>
  return (
    <button type="button" className={`gr-proof${big ? ' is-big' : ''}`} aria-expanded={big} disabled={!url} onClick={() => setBig(!big)}>
      {url ? <img src={url} alt={`Proof of ${item.roomName}`} /> : <span className="gr-proof-wait" />}
      <small>{big ? 'Tap to make it small' : 'Proof of the system number. Tap to make it big'}</small>
    </button>
  )
}

function WaitingRequest({ item, onApproved, onChanged }) {
  const [asking, setAsking] = useState('')
  const [username, setUsername] = useState(() => item.username)
  const [email, setEmail] = useState(item.email)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function answer(kind, body) {
    setBusy(true)
    setError('')
    try {
      const data = await request(API.Answer(item.id, kind), { method: 'POST', body: body && JSON.stringify(body) })
      if (kind === 'approve') onApproved(data.room, data.passwordToken)
      notifyAuditLogUpdated()
      onChanged()
    } catch (problem) {
      setError(problem.message)
      if (['ALREADY_ANSWERED', 'NOT_FOUND'].includes(problem.code)) onChanged()
    } finally {
      setBusy(false)
    }
  }
  const ask = (kind) => { setAsking(kind); setError('') }

  return (
    <li className="gr-request">
      <div className="gr-head">
        <b>{item.roomName}</b>
        <small>Gameroom ID: {item.roomCode} · {when(item.at)}</small>
      </div>
      <ul className="gr-facts">
        <li><Icon name="user" /> {item.ownerName}</li>
        <li><Icon name="phone" /> <a href={`tel:+${item.phone}`}>{niceUsPhone(item.phone)}</a></li>
        <li><Icon name="mail" /> <a href={`mailto:${item.email}`}>{item.email}</a></li>
        {item.distributor && <li><Icon name="users" /> Distributor: {item.distributor}</li>}
        {/^https?:\/\//.test(item.promoLink) && <li><Icon name="link" /> <a href={item.promoLink} target="_blank" rel="noopener noreferrer nofollow">{item.promoLink}</a></li>}
      </ul>
      {item.hasProof && <Proof item={item} />}
      {item.note && <p className="gr-note">{item.note}</p>}
      {error && <p className="status-banner error" role="alert">{error}</p>}
      {asking === 'approve' && (
        <form className="room-ask" onSubmit={(event) => { event.preventDefault(); answer('approve', { username: username.trim(), email: email.trim() }) }}>
          <p>This opens <b>{item.roomName}</b> with {item.ownerName} as its master. You then get a private link to send them, to choose their own password.</p>
          <label>Their username<input value={username} maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck="false" onChange={(event) => setUsername(event.target.value)} /></label>
          <label>Their email<input type="email" value={email} maxLength={255} autoComplete="off" onChange={(event) => setEmail(event.target.value)} /></label>
          <div>
            <button type="submit" className="room-btn is-main" disabled={busy || !username.trim()}>{busy ? 'One moment...' : 'Approve and open'}</button>
            <button type="button" className="room-btn" disabled={busy} onClick={() => ask('')}>Cancel</button>
          </div>
        </form>
      )}
      {asking === 'reject' && (
        <div className="room-ask is-danger" role="group" aria-label={`Reject ${item.roomName}`}>
          <p>Reject <b>{item.roomName}</b>? Play4Perks does not tell them. Call or write to them yourself if you want.</p>
          <div>
            <button type="button" className="room-btn is-danger" disabled={busy} onClick={() => answer('reject')}>{busy ? 'One moment...' : 'Yes, reject'}</button>
            <button type="button" className="room-btn" disabled={busy} onClick={() => ask('')}>Cancel</button>
          </div>
        </div>
      )}
      {!asking && (
        <div className="gr-actions">
          <button type="button" className="room-btn is-main" onClick={() => ask('approve')}><Icon name="check" /> Approve</button>
          <button type="button" className="room-btn" onClick={() => ask('reject')}><Icon name="x" /> Reject</button>
        </div>
      )}
    </li>
  )
}

export function GameroomRequests({ onApproved }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => request(API.List).then((result) => { setData(result); setError('') }).catch((problem) => setError(problem.message)), [])
  useEffect(() => {
    load()
    const timer = window.setInterval(() => { if (!document.hidden) load() }, LOOK_AGAIN)
    return () => window.clearInterval(timer)
  }, [load])

  if (!data) return error ? <p className="status-banner error" role="alert">{error}</p> : null
  if (!data.waiting.length && !data.answered.length) return null
  return (
    <section className="gr-card" aria-labelledby="gameroom-requests-title">
      <h2 id="gameroom-requests-title">Gameroom requests {data.waiting.length > 0 && <span>{data.waiting.length}</span>}</h2>
      {data.waiting.length > 0
        ? <ul className="gr-list">{data.waiting.map((item) => <WaitingRequest key={item.id} item={item} onApproved={onApproved} onChanged={load} />)}</ul>
        : <p className="gr-none">Nobody is waiting.</p>}
      {data.answered.length > 0 && (
        <details className="gr-old">
          <summary>Answered requests <Icon name="chevron-down" /></summary>
          <ul>
            {data.answered.map((item) => (
              <li key={item.id}>
                <span><b>{item.roomName}</b><small>ID {item.roomCode} · {item.ownerName} · {niceUsPhone(item.phone)}</small></span>
                <em className={`is-${item.status}`}>{item.status === 'approved' ? 'Approved' : 'Rejected'}<small>{when(item.decidedAt)}</small></em>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
