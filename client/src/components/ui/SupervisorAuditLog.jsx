import { staffToken } from '../../staffRole'
import { useEffect, useRef, useState } from 'react'
import config from '../../config'
import { AUDIT_LOG_UPDATED_EVENT } from '../../auditEvents'
import { auditIcon, auditLines, auditTone, dayText, plainWords, roleText, targetText, timeText } from '../../auditText'
import { recallStaffData, rememberStaffData } from '../../staffMemory'
import { accessChange } from '../../staffAccess'
import { GlobalLoader } from './GlobalLoader'
import { Icon } from './Icon'
import './SupervisorAuditLog.css'

function accessLines(details) {
  const { before, after, ...rest } = (typeof details === 'string' ? JSON.parse(details) : details) || {}
  return [...accessChange(before, after), ...auditLines(rest)]
}

function Entry({ log }) {
  const lines = log.action === 'staff_access_changed' ? accessLines(log.details) : auditLines(log.details)
  return (
    <li className={`audit-entry is-${auditTone(log.action)}`}>
      <span className="audit-icon"><Icon name={auditIcon(log.action)} /></span>
      <div className="audit-what">
        <b>{plainWords(log.action)}</b>
        <span>{targetText(log)}</span>
      </div>
      <div className="audit-who">
        <time dateTime={log.createdAt}>{timeText(log.createdAt)}</time>
        <b>{log.actorName}</b>
        {roleText(log.actorRole) && <span>{roleText(log.actorRole)}</span>}
      </div>
      {lines.length > 0 && (
        <dl className="audit-lines">
          {lines.map((line, index) => (
            <div key={`${line.name}-${index}`}>
              {line.name && <dt>{line.name}</dt>}
              <dd>{line.to === undefined ? line.value : <><s>{line.from}</s><i aria-label="changed to">→</i><strong>{line.to}</strong></>}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  )
}

// `boxed`: on the dashboard it scrolls in its own box, so what is under it stays near.
export function SupervisorAuditLog({ boxed = false }) {
  // The newest page of the last visit is there at once, while the newest entries load.
  const [first] = useState(() => recallStaffData('supervisor', 'auditLog'))
  const [logs, setLogs] = useState(first?.logs || [])
  const [pagination, setPagination] = useState(first?.pagination || { page: 1, pageCount: 1, total: 0 })
  const top = useRef(null)
  const [page, setPage] = useState(1)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const refreshAuditLog = () => {
      setPage(1)
      setRefreshVersion((current) => current + 1)
    }
    window.addEventListener(AUDIT_LOG_UPDATED_EVENT, refreshAuditLog)
    return () => window.removeEventListener(AUDIT_LOG_UPDATED_EVENT, refreshAuditLog)
  }, [])

  useEffect(() => {
    const token = staffToken()
    const controller = new AbortController()
    setLoading(true)
    setError('')
    fetch(`${config.REST_API.Supervisor.AuditLogs}?page=${page}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to load audit logs.')
        setLogs(data.logs || [])
        setPagination(data.pagination || { page: 1, pageCount: 1, total: 0 })
        if (page === 1) rememberStaffData('supervisor', 'auditLog', { logs: data.logs || [], pagination: data.pagination })
        setError('')
      })
      .catch((loadError) => {
        if (loadError.name !== 'AbortError') setError(loadError.message || 'Unable to load audit logs.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [page, refreshVersion])

  const days = []
  logs.forEach((log) => {
    const day = dayText(log.createdAt)
    if (days.at(-1)?.day !== day) days.push({ day, logs: [] })
    days.at(-1).logs.push(log)
  })

  function turnTo(next) {
    setPage(next)
    top.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <section className={`audit-log${boxed ? ' is-boxed' : ''}`} aria-label="Audit log" ref={top}>
      <header>
        <div>
          <h2>What was changed</h2>
          <p>Who did it, when, and what is different now.</p>
        </div>
        {pagination.total > 0 && <span className="audit-count">{pagination.total.toLocaleString('en-US')} events</span>}
      </header>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {loading && !logs.length && <GlobalLoader message="Loading..." />}
      {!loading && !error && !logs.length && <p className="audit-empty">Nothing has been recorded yet.</p>}
      {logs.length > 0 && (
        <div className={`audit-days${loading ? ' is-loading' : ''}`} aria-busy={loading}>
          {days.map(({ day, logs: entries }) => (
            <div key={`${day}-${entries[0].id}`}>
              <h3>{day}</h3>
              <ul>{entries.map((log) => <Entry key={log.id} log={log} />)}</ul>
            </div>
          ))}
        </div>
      )}
      {pagination.pageCount > 1 && (
        <nav className="audit-pages" aria-label="Pages of the audit log">
          <button type="button" onClick={() => turnTo(pagination.page - 1)} disabled={loading || pagination.page <= 1}><Icon name="chevron-left" />Newer</button>
          <span>Page {pagination.page} of {pagination.pageCount}</span>
          <button type="button" onClick={() => turnTo(pagination.page + 1)} disabled={loading || pagination.page >= pagination.pageCount}>Older<Icon name="chevron" /></button>
        </nav>
      )}
    </section>
  )
}
