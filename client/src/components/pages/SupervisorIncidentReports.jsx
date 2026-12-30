import { onBasicPages, staffToken } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMasterAccess } from '../../bannerAccess'
import config from '../../config'
import { useRefreshes } from '../../live'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import './GameCredit.css'
import './Promos.css'
import './SupervisorMessages.css'
import './SupervisorFeatureRequests.css'
import './SupervisorIncidentReports.css'

// Incident Reports: every time a basic user called a manager into a chat, and how it was solved.
// Only to read, for the room's master account; a grandmaster reads every room's.
const API = `${config.REST_API.Support.Base}/incident-reports`
const STATES = { open: 'Waiting for a manager', done: 'Solved', cancelled: 'Not needed any more' }

async function load(params) {
  const response = await fetch(`${API}?${new URLSearchParams(params)}`, { cache: 'no-store', headers: { Authorization: `Bearer ${staffToken()}` } })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const when = (at) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
function took(report) {
  const minutes = Math.round((report.finishedAt - report.askedAt) / 60000)
  if (minutes < 1) return 'less than a minute'
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

function Report({ report, owner, opened }) {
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
      {reports.length === 0 ? <p className="gc-muted">No reports yet.</p> : <ul>{reports.map((report) => <Report key={report.id} report={report} owner={data.owner} opened={params.get('report') === String(report.id)} />)}</ul>}
      {hasMore && <div className="pm-actions"><button type="button" className="gc-primary" onClick={more}>Show older</button></div>}
    </section>
  )
}

export function SupervisorIncidentReportsPage() {
  const isMaster = useMasterAccess()
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="incident">Incident Reports</StaffTitle></div>
      {isMaster === false
        ? <p className="staff-view-only-note"><Icon name="lock" /> Only the master account can read the incident reports.</p>
        : isMaster && <Reports />}
    </AppLayout>
  )
}
