import { staffToken } from '../../staffRole'
import { useCallback, useEffect, useRef, useState } from 'react'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { useMasterAccess } from '../../bannerAccess'
import config from '../../config'
import { useRefreshes } from '../../live'
import { draftProblem, EMPTY_DRAFT, newRequestKey, playersText, reachText } from '../../masterMessage'
import { useStaffRemembered } from '../../staffMemory'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import './SendMessage.css'

const API = config.REST_API.Messages

async function request(options = {}) {
  const response = await fetch(API, {
    cache: 'no-store',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${staffToken()}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const when = (at) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// The soft ribbon of light in the title and at the end of the page.
function Ribbon({ className }) {
  return (
    <svg className={`sm-ribbon ${className}`} viewBox="0 0 700 150" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="sm-ribbon-fill" x1="0" y1="0" x2="1" y2="0"><stop offset=".1" stopColor="#8d2be8" stopOpacity="0" /><stop offset="1" stopColor="#b63bff" stopOpacity=".5" /></linearGradient>
        <linearGradient id="sm-ribbon-line" x1="0" y1="0" x2="1" y2="0"><stop offset=".1" stopColor="#c668ff" stopOpacity="0" /><stop offset=".7" stopColor="#d58bff" stopOpacity=".85" /><stop offset="1" stopColor="#c668ff" stopOpacity=".15" /></linearGradient>
      </defs>
      <path d="M0 150C250 140 430 95 700 0V62C480 128 260 150 0 150Z" fill="url(#sm-ribbon-fill)" />
      <path d="M0 150C250 140 430 95 700 0" fill="none" stroke="url(#sm-ribbon-line)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function Choice({ label, value, onChange, children }) {
  return (
    <label className="sm-field">
      <span><b>{label}</b></span>
      <span className="sm-choice">
        <select value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
        <Icon name="chevron-up" /><Icon name="chevron-down" />
      </span>
    </label>
  )
}

// How it looks on a player's phone.
function PhonePreview({ draft }) {
  return (
    <div className="sm-preview">
      <b>On the player’s phone</b>
      <div className="sm-phone">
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
    <section className="sm-card sm-form">
      <form onSubmit={(event) => { event.preventDefault(); if (problem) setError(problem); else setAsking(true) }} noValidate>
        <fieldset disabled={sending}>
          <label className="sm-field">
            <span><b>Title</b><small>{draft.title.length}/{data.titleMax}</small></span>
            <input value={draft.title} maxLength={data.titleMax} placeholder="Please verify your birthday" autoComplete="off" onChange={(event) => change({ title: event.target.value })} />
          </label>
          <label className="sm-field">
            <span><b>Message</b><small>{draft.message.length}/{data.messageMax}</small></span>
            <textarea rows={4} value={draft.message} maxLength={data.messageMax} placeholder="What do you want to tell your players?" onChange={(event) => change({ message: event.target.value })} />
          </label>
          <div className="sm-two">
            <Choice label="Who gets it" value={draft.group} onChange={(value) => change({ group: value })}>
              {data.groups.map(({ key, label, players }) => <option key={key} value={key}>{label} ({players.toLocaleString('en-US')})</option>)}
            </Choice>
            <Choice label="Tapping it opens" value={draft.page} onChange={(value) => change({ page: value })}>
              <option value="">Home</option>
              {data.pages.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
            </Choice>
          </div>
          <PhonePreview draft={draft} />
          {group && <p className="sm-reach">{reachText(group)}{data.night && group.phones > 0 ? ' It is night in the US, so phones get it at 9 AM Eastern. The bell shows it right away.' : ''}</p>}
        </fieldset>
        {error && <p className="sm-error" role="alert">{error}</p>}
        {done && <div className="status-banner success" role="status">{done}</div>}
        {asking ? (
          <div className="sm-confirm" role="group" aria-label="Send this message?" ref={confirm}>
            <p><b>Send it to {playersText(group.players)}?</b> A sent message can’t be taken back.</p>
            <div className="sm-actions">
              <button type="button" className="sm-send" disabled={sending} onClick={send}>{sending ? 'Sending…' : 'Yes, send it'}</button>
              <button type="button" className="sm-cancel" disabled={sending} onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="submit" className="sm-send is-wide"><Icon name="send" />Send message</button>
        )}
      </form>
    </section>
  )
}

function SentMessages({ sent }) {
  return (
    <section className="sm-card sm-sent">
      <h2>Sent messages</h2>
      {sent.length === 0 ? <p>Nothing sent yet.</p> : (
        <ul>
          {sent.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <p>{item.message}</p>
              <small>{when(item.at)} · {item.group} · {item.sentBy}{item.page ? ` · Opens ${item.page}` : ''}</small>
              <small className="sm-read">Opened by {item.opened.toLocaleString('en-US')} of {playersText(item.players)}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Messages() {
  const [data, setData] = useStaffRemembered('supervisor', 'messages')
  const [error, setError] = useState('')
  const refreshes = useRefreshes()
  const load = useCallback(() => request().then((result) => { setData(result); setError('') }).catch((problem) => setError(problem.message)), [setData])
  useEffect(() => { load() }, [load, refreshes])
  if (!data) return <section className="sm-card sm-form">{error ? <p className="sm-error" role="alert">{error}</p> : <GlobalLoader message="Loading..." />}</section>
  return <><MessageForm data={data} onSent={load} /><SentMessages sent={data.sent} /></>
}

export function SupervisorMessagesPage() {
  const isMaster = useMasterAccess()
  return (
    <AppLayout route="supervisor">
      <div className="sm-page">
        <header className="sm-title"><Ribbon className="is-title" /><StaffTitle picture="message">Send a Message</StaffTitle></header>
        {isMaster === false
          ? <section className="sm-card sm-form"><p className="sm-reach">Only the master account can send messages to players.</p></section>
          : isMaster && <Messages />}
        <Ribbon className="is-end" />
      </div>
    </AppLayout>
  )
}
