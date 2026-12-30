import { staffToken } from '../../staffRole'
import { useCallback, useEffect, useRef, useState } from 'react'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { useMasterAccess } from '../../bannerAccess'
import config from '../../config'
import { useRefreshes } from '../../live'
import { newRequestKey } from '../../masterMessage'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import './GameCredit.css'
import './Promos.css'
import './SupervisorMessages.css'
import './SupervisorFeatureRequests.css'

// Request a Feature: a game room's master account writes what it needs. The platform owner sees
// every room's requests here and answers them.

const API = config.REST_API.FeatureRequests
const ANSWERS = [['planned', 'Planned'], ['done', 'Done'], ['not_now', 'Not now']]
const EMPTY = { title: '', details: '' }

async function request(path = '', options = {}) {
  const response = await fetch(`${API}${path}`, {
    cache: 'no-store',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${staffToken()}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const when = (at) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

function RequestForm({ data, onSent }) {
  const [draft, setDraft] = useState(EMPTY)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const requestKey = useRef(newRequestKey())
  const change = (part) => { requestKey.current = newRequestKey(); setDraft((current) => ({ ...current, ...part })); setError(''); setDone(false) }

  async function send(event) {
    event.preventDefault()
    setSending(true)
    setError('')
    try {
      await request('', { method: 'POST', body: JSON.stringify({ ...draft, requestKey: requestKey.current }) })
      change(EMPTY)
      setDone(true)
      notifyAuditLogUpdated()
      onSent()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card mm-form">
      <form onSubmit={send} noValidate>
        <fieldset disabled={sending}>
          <label className="mm-field">
            <span><b>Title</b><small>{draft.title.length}/{data.titleMax}</small></span>
            <input value={draft.title} maxLength={data.titleMax} placeholder="For example: a weekly report" autoComplete="off" onChange={(event) => change({ title: event.target.value })} />
          </label>
          <label className="mm-field">
            <span><b>What do you need?</b><small>{draft.details.length}/{data.detailsMax}</small></span>
            <textarea rows={6} value={draft.details} maxLength={data.detailsMax} placeholder="What should it do, and how would it help your gameroom?" onChange={(event) => change({ details: event.target.value })} />
          </label>
        </fieldset>
        {error && <p className="gc-error" role="alert">{error}</p>}
        {done && <div className="status-banner success" role="status">Request sent. You get an alert when there is an answer.</div>}
        <div className="pm-actions"><button type="submit" className="gc-primary" disabled={sending || !draft.title.trim() || !draft.details.trim()}>{sending ? 'Sending…' : 'Send request'}</button></div>
      </form>
    </section>
  )
}

function RequestList({ data, onChanged }) {
  const [saving, setSaving] = useState(0)
  const [error, setError] = useState('')
  async function answer(id, status) {
    setSaving(id)
    setError('')
    try {
      await request(`/${id}`, { method: 'PUT', body: JSON.stringify({ status }) })
      notifyAuditLogUpdated()
      await onChanged()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setSaving(0)
    }
  }

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card mm-sent fr-list">
      <h2>{data.owner ? 'From your game rooms' : 'Your requests'}</h2>
      {error && <p className="gc-error" role="alert">{error}</p>}
      {data.requests.length === 0 ? <p className="gc-muted">No requests yet.</p> : (
        <ul>
          {data.requests.map((item) => (
            <li key={item.id}>
              <div className="fr-head">
                <strong>{item.title}</strong>
                <em className={`is-${item.status}`}>{ANSWERS.find(([status]) => status === item.status)?.[1] || (data.owner ? 'New' : 'Waiting')}</em>
              </div>
              <p>{item.details}</p>
              <small>{data.owner ? `${item.room} · ` : ''}{item.requestedBy} · {when(item.at)}</small>
              {data.owner && (
                <div className="fr-answers" role="group" aria-label={`Answer ${item.title}`}>
                  {ANSWERS.map(([status, label]) => (
                    <button key={status} type="button" aria-pressed={item.status === status} disabled={Boolean(saving)} onClick={() => item.status !== status && answer(item.id, status)}>{label}</button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function FeatureRequests({ onOwner }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const refreshes = useRefreshes()
  const load = useCallback(() => request().then((result) => { setData(result); setError(''); onOwner(result.owner) }).catch((problem) => setError(problem.message)), [onOwner])
  useEffect(() => { load() }, [load, refreshes])
  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  if (data.owner) return <RequestList data={data} onChanged={load} />
  return <div className="mm-grid"><RequestForm data={data} onSent={load} /><RequestList data={data} onChanged={load} /></div>
}

export function SupervisorFeatureRequestsPage() {
  const isMaster = useMasterAccess()
  const [owner, setOwner] = useState(false)
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="idea">{owner ? 'Feature Requests' : 'Request a Feature'}</StaffTitle></div>
      {isMaster === false
        ? <p className="staff-view-only-note"><Icon name="lock" /> Only the master account can request features.</p>
        : isMaster && <FeatureRequests onOwner={setOwner} />}
    </AppLayout>
  )
}
