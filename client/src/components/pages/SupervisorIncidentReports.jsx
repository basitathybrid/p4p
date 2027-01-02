import { onBasicPages, staffToken } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router-dom'
import { useMasterAccess } from '../../bannerAccess'
import config from '../../config'
import { useRefreshes } from '../../live'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { Popup } from '../ui/Popup'
import { StaffTitle } from '../ui/PageTitle'
import './GameCredit.css'
import './Promos.css'
import './SupervisorMessages.css'
import '../ui/SavedReplies.css'
import './SupervisorFeatureRequests.css'
import './SupervisorIncidentReports.css'

// Incident Reports: every time a basic user called a manager into a chat, and how it was solved.
// Only to read, for the room's master account; a grandmaster reads every room's, and can ask the supervisor
// who solved a case to explain why it took long. That supervisor writes the answer at the top of this page.
const API = config.REST_API.Support.Base
const STATES = { open: 'Waiting for a manager', done: 'Solved', cancelled: 'Not needed any more' }

async function request(path, body) {
  const response = await fetch(`${API}${path}`, {
    cache: 'no-store', headers: { Authorization: `Bearer ${staffToken()}`, ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}
const load = (params) => request(`/incident-reports?${new URLSearchParams(params)}`)

const when = (at) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
function took(report) {
  const minutes = Math.round((report.finishedAt - report.askedAt) / 60000)
  if (minutes < 1) return 'less than a minute'
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

// One press sends one request; the window or box stays with its text when it did not work.
function useSending(onDone) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function send(path, body) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await request(path, body); onDone() } catch (problem) { setError(problem.message) } finally { setBusy(false) }
  }
  return { busy, error, setError, send }
}

function AskWindow({ report, onClose, onSent }) {
  const [note, setNote] = useState('')
  const { busy, error, send } = useSending(onSent)
  return createPortal(
    <Popup className="sr-popup" labelledBy="ir-ask-title" onClose={onClose}>
      <h2 id="ir-ask-title">Ask {report.finishedBy} to explain</h2>
      <form className="sr-form" onSubmit={(event) => { event.preventDefault(); send(`/help/${report.id}/explain`, { note }) }}>
        <label htmlFor="ir-ask-note">Your message <small>You can leave this empty</small></label>
        <textarea id="ir-ask-note" rows={3} maxLength={300} value={note} placeholder={`Why did this take ${took(report)}?`} onChange={(event) => setNote(event.target.value)} />
        <small className="sr-hint">{report.finishedBy} gets an alert. The answer comes back to this report.</small>
        {error && <p className="sr-error" role="alert">{error}</p>}
        <div className="sr-actions"><button type="submit" className="gc-primary" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button></div>
      </form>
    </Popup>, document.querySelector('.app-shell') || document.body)
}

// For the supervisor who was asked: what the case was, and the box for the answer.
function Explain({ item, opened, onSent }) {
  const [answer, setAnswer] = useState('')
  const { busy, error, setError, send } = useSending(onSent)
  function submit(event) {
    event.preventDefault()
    if (answer.trim().length < 10) { setError('Write a few words about why it took long.'); return }
    send(`/help/${item.id}/explanation`, { answer })
  }
  return (
    <li className={opened ? 'is-opened' : undefined}>
      <div className="fr-head"><strong>Helping {item.askedBy} took {took(item)}</strong></div>
      <small>{item.room} · {when(item.askedAt)} · Player: {item.player || 'Unknown'}</small>
      <dl>
        <div><dt>Problem</dt><dd>{item.issue}</dd></div>
        <div><dt>What was done</dt><dd>{item.actions}</dd></div>
      </dl>
      {item.note && <p className="ir-note">{item.explainAskedBy}: “{item.note}”</p>}
      <form className="ir-answer" onSubmit={submit} noValidate>
        <label htmlFor={`ir-answer-${item.id}`}>Why did it take this long?</label>
        <textarea id={`ir-answer-${item.id}`} rows={3} maxLength={1000} value={answer} placeholder="A short explanation" onChange={(event) => { setError(''); setAnswer(event.target.value) }} />
        {error && <p className="gc-error" role="alert">{error}</p>}
        <button type="submit" className="gc-primary" disabled={busy}>{busy ? 'Sending…' : 'Send explanation'}</button>
      </form>
    </li>
  )
}

function Explanations({ isMaster }) {
  const [items, setItems] = useState(null)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [params] = useSearchParams()
  const refreshes = useRefreshes()
  useEffect(() => {
    let gone = false
    request('/explanations').then((data) => { if (!gone) { setItems(data.explanations); setError('') } }).catch((problem) => { if (!gone) setError(problem.message) })
    return () => { gone = true }
  }, [refreshes])

  return (
    <>
      {error && !items && <div className="status-banner error" role="alert">{error}</div>}
      {sent && <div className="status-banner success" role="status">Your explanation was sent.</div>}
      {items?.length > 0 && (
        <section className="supervisor-audit-panel card-light gc-supervisor pm-card mm-sent ir-list">
          <h2>Please explain</h2>
          <p>The grandmaster asks why {items.length === 1 ? 'this case' : 'these cases'} took long. Only the grandmaster reads your answer.</p>
          <ul>{items.map((item) => <Explain key={item.id} item={item} opened={params.get('explain') === String(item.id)} onSent={() => { setSent(true); setItems((now) => now.filter(({ id }) => id !== item.id)) }} />)}</ul>
        </section>
      )}
      {isMaster === false && items?.length === 0 && !sent && <p className="staff-view-only-note"><Icon name="lock" /> Only the master account can read the incident reports.</p>}
    </>
  )
}

function Report({ report, owner, opened, onChanged }) {
  const [asking, setAsking] = useState(false)
  const { explain } = report
  return (
    <li className={opened ? 'is-opened' : undefined}>
      <div className="fr-head"><strong>{report.askedBy}</strong><em className={`is-${report.status}`}>{STATES[report.status]}</em></div>
      <small>{owner ? `${report.room} · ` : ''}{when(report.askedAt)} · Player: {report.player || 'Unknown'}</small>
      {report.note && <p className="ir-note">“{report.note}”</p>}
      {report.status === 'done' && (
        <dl>
          <div><dt>Problem</dt><dd>{report.issue}</dd></div>
          <div><dt>What was done</dt><dd>{report.actions}</dd></div>
        </dl>
      )}
      {report.status === 'done' && <small>Solved by {report.finishedBy} in {took(report)}</small>}
      {explain && (
        <div className="ir-explain">
          <b>{explain.answer ? `${report.finishedBy} explained` : `Waiting for ${report.finishedBy} to explain`}</b>
          {explain.answer && <p>{explain.answer}</p>}
          <small>Asked by {explain.askedBy}, {when(explain.askedAt)}{explain.note ? ` · “${explain.note}”` : ''}</small>
        </div>
      )}
      {report.canAsk && <button type="button" className="gc-primary ir-ask" onClick={() => setAsking(true)}><Icon name="clock" />Ask for an explanation</button>}
      {asking && <AskWindow report={report} onClose={() => setAsking(false)} onSent={() => { setAsking(false); onChanged(report.id) }} />}
      {report.here && !onBasicPages() && <Link className="ir-chat" to={`/supervisor/chat?help=${report.id}`}><Icon name="message" />Open the chat</Link>}
    </li>
  )
}

function Reports() {
  const [data, setData] = useState(null)
  const [older, setOlder] = useState({ reports: [], hasMore: null })
  const [staff, setStaff] = useState('')
  const [error, setError] = useState('')
  const [params] = useSearchParams()
  const refreshes = useRefreshes()
  const fetchFirst = useCallback(() => {
    let gone = false
    load(staff ? { staff } : {}).then((result) => { if (!gone) { setData(result); setOlder({ reports: [], hasMore: null }); setError('') } }).catch((problem) => { if (!gone) setError(problem.message) })
    return () => { gone = true }
  }, [staff])
  useEffect(() => fetchFirst(), [fetchFirst, refreshes])

  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  const reports = [...data.reports, ...older.reports]
  const hasMore = older.hasMore ?? data.hasMore
  async function more() {
    try {
      const next = await load({ ...(staff ? { staff } : {}), before: reports[reports.length - 1].id })
      setOlder((now) => ({ reports: [...now.reports, ...next.reports], hasMore: next.hasMore }))
    } catch (problem) { setError(problem.message) }
  }

  // Only this report is fetched again, so the list stays where it is, also far down.
  async function renew(id) {
    try {
      const { reports: [fresh] } = await load({ before: id + 1 })
      if (fresh?.id !== id) return
      const put = (list) => list.map((item) => (item.id === id ? fresh : item))
      setData((now) => ({ ...now, reports: put(now.reports) }))
      setOlder((now) => ({ ...now, reports: put(now.reports) }))
    } catch (problem) { setError(problem.message) }
  }

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card mm-sent ir-list">
      <div className="ir-top">
        <p>When a VA calls a manager into a chat, the manager writes here what happened.</p>
        {data.people.length > 0 && (
          <label className="mm-field"><span><b>VA</b></span>
            <select value={staff} onChange={(event) => setStaff(event.target.value)}>
              <option value="">Everyone</option>
              {data.people.map((person) => <option key={person.name} value={person.name}>{person.name} ({person.calls})</option>)}
            </select>
          </label>
        )}
      </div>
      {error && <p className="gc-error" role="alert">{error}</p>}
      {reports.length === 0 ? <p className="gc-muted">No reports yet.</p> : <ul>{reports.map((report) => <Report key={report.id} report={report} owner={data.owner} opened={params.get('report') === String(report.id)} onChanged={renew} />)}</ul>}
      {hasMore && <div className="pm-actions"><button type="button" className="gc-primary" onClick={more}>Show older</button></div>}
    </section>
  )
}

export function SupervisorIncidentReportsPage() {
  const isMaster = useMasterAccess()
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="incident">Incident Reports</StaffTitle></div>
      {onBasicPages()
        ? isMaster === false && <p className="staff-view-only-note"><Icon name="lock" /> Only the master account can read the incident reports.</p>
        : <Explanations isMaster={isMaster} />}
      {isMaster && <Reports />}
    </AppLayout>
  )
}
