import { useCallback, useEffect, useRef, useState } from 'react'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { useMasterAccess } from '../../bannerAccess'
import config from '../../config'
import { useRefreshes } from '../../live'
import { draftProblem, EMPTY_DRAFT, newRequestKey, playersText, reachText } from '../../masterMessage'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import './GameCredit.css'
import './Promos.css'
import './SupervisorMessages.css'

const API = config.REST_API.Messages

async function request(options = {}) {
  const response = await fetch(API, {
    cache: 'no-store',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${localStorage.getItem('p4p_supervisor_token')}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const when = (at) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// How it looks on a player's phone.
function PhonePreview({ draft }) {
  return (
    <div className="mm-preview">
      <b>On the player’s phone</b>
      <div className="mm-phone">
        <img src="/apple-touch-icon.png" alt="" />
        <div><strong>{draft.title.trim() || 'Your title'}</strong><p>{draft.message.trim() || 'Your message'}</p></div>
        <small>now</small>
      </div>
    </div>
  )
}

function MessageForm({ data, onSent }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const [asking, setAsking] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const requestKey = useRef(newRequestKey())
  const confirm = useRef(null)
  const group = data.groups.find(({ key }) => key === draft.group)
  const problem = draftProblem(draft, group)
  // Another text is another message, so it gets a new key.
  const change = (part) => { requestKey.current = newRequestKey(); setDraft((current) => ({ ...current, ...part })); setAsking(false); setError(''); setDone('') }
  useEffect(() => { if (asking) confirm.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [asking])

  async function send() {
    setSending(true)
    setError('')
    try {
      const { players } = await request({ method: 'POST', body: JSON.stringify({ ...draft, requestKey: requestKey.current }) })
      change(EMPTY_DRAFT)
      setDone(`Sent to ${playersText(players)}.`)
      notifyAuditLogUpdated()
      onSent()
    } catch (sendError) {
      setError(sendError.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card mm-form">
      <form onSubmit={(event) => { event.preventDefault(); if (!problem) setAsking(true) }} noValidate>
        <fieldset disabled={sending}>
          <label className="mm-field">
            <span><b>Title</b><small>{draft.title.length}/{data.titleMax}</small></span>
            <input value={draft.title} maxLength={data.titleMax} placeholder="Please verify your birthday" autoComplete="off" onChange={(event) => change({ title: event.target.value })} />
          </label>
          <label className="mm-field">
            <span><b>Message</b><small>{draft.message.length}/{data.messageMax}</small></span>
            <textarea rows={4} value={draft.message} maxLength={data.messageMax} placeholder="What do you want to tell your players?" onChange={(event) => change({ message: event.target.value })} />
          </label>
          <div className="mm-two">
            <label className="mm-field">
              <span><b>Who gets it</b></span>
              <select value={draft.group} onChange={(event) => change({ group: event.target.value })}>
                {data.groups.map(({ key, label, players }) => <option key={key} value={key}>{label} ({players.toLocaleString('en-US')})</option>)}
              </select>
            </label>
            <label className="mm-field">
              <span><b>Tapping it opens</b></span>
              <select value={draft.page} onChange={(event) => change({ page: event.target.value })}>
                <option value="">Home</option>
                {data.pages.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          </div>
          <PhonePreview draft={draft} />
          {group && <p className="mm-reach">{reachText(group)}{data.night && group.phones > 0 ? ' It is night in the US, so phones get it at 9 AM Eastern. The bell shows it right away.' : ''}</p>}
        </fieldset>
        {error && <p className="gc-error" role="alert">{error}</p>}
        {done && <div className="status-banner success" role="status">{done}</div>}
        {asking ? (
          <div className="mm-confirm" role="group" aria-label="Send this message?" ref={confirm}>
            <p><b>Send it to {playersText(group.players)}?</b> A sent message can’t be taken back.</p>
            <div className="pm-actions">
              <button type="button" className="gc-primary" disabled={sending} onClick={send}>{sending ? 'Sending…' : 'Yes, send it'}</button>
              <button type="button" className="gc-secondary" disabled={sending} onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="pm-actions"><button type="submit" className="gc-primary" disabled={Boolean(problem)}>Send message</button></div>
        )}
      </form>
    </section>
  )
}

function SentMessages({ sent }) {
  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card mm-sent">
      <h2>Sent messages</h2>
      {sent.length === 0 ? <p className="gc-muted">Nothing sent yet.</p> : (
        <ul>
          {sent.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <p>{item.message}</p>
              <small>{when(item.at)} · {item.group} · {item.sentBy}{item.page ? ` · Opens ${item.page}` : ''}</small>
              <small className="mm-read">Opened by {item.opened.toLocaleString('en-US')} of {playersText(item.players)}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Messages() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const refreshes = useRefreshes()
  const load = useCallback(() => request().then((result) => { setData(result); setError('') }).catch((problem) => setError(problem.message)), [])
  useEffect(() => { load() }, [load, refreshes])
  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  return <div className="mm-grid"><MessageForm data={data} onSent={load} /><SentMessages sent={data.sent} /></div>
}

export function SupervisorMessagesPage() {
  const isMaster = useMasterAccess()
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="message">Send a Message</StaffTitle></div>
      {isMaster === false
        ? <p className="staff-view-only-note"><Icon name="lock" /> Only the master account can send messages to players.</p>
        : isMaster && <Messages />}
    </AppLayout>
  )
}
