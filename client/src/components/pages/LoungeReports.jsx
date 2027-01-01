import { staffToken } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { POPULAR_GAMES } from '../../data/popularGames'
import { AppLayout } from '../layout/AppLayout'
import './LoungeReports.css'
import { StaffTitle } from '../ui/PageTitle'

const REFRESH_MS = 30000

function supervisorHeaders() {
  const token = staffToken()
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
}

// A reported photo of the players' group chat, fetched with the staff's sign-in.
function ReportedPhoto({ id }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let url = ''
    let here = true
    fetch(config.REST_API.Lounge.ReportImage(id), { headers: supervisorHeaders() })
      .then((response) => { if (!response.ok) throw new Error('No photo'); return response.blob() })
      .then((blob) => { if (here) { url = URL.createObjectURL(blob); setSrc(url) } })
      .catch(() => {})
    return () => { here = false; if (url) URL.revokeObjectURL(url) }
  }, [id])
  return src ? <a className="lounge-report-photo" href={src} target="_blank" rel="noreferrer"><img src={src} alt="Reported" /></a> : <p className="lounge-report-meta">Loading the photo…</p>
}

const placeName = (slug) => (slug === 'group-chat' ? 'P4P Chat' : `${gameName(slug)} lounge`)
function gameName(slug) {
  return POPULAR_GAMES.find((game) => game.slug === slug)?.name || slug
}

function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString()
}

const ACTION_LABELS = {
  dismiss: 'Report dismissed. The message stays.',
  remove: 'Message removed.',
  remove_and_block: 'Message removed and the player is blocked from all lounges and P4P Chat.',
}

export function SupervisorLoungeReportsPage() {
  const [reports, setReports] = useState([])
  const [bans, setBans] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(null)
  const [confirmBlock, setConfirmBlock] = useState(null)

  const load = useCallback(async (signal) => {
    try {
      const response = await fetch(config.REST_API.Lounge.Reports, { headers: supervisorHeaders(), cache: 'no-store', signal })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to load lounge reports.')
      setReports(data.reports)
      setBans(data.bans)
      setError('')
    } catch (loadError) {
      if (!signal?.aborted) setError(loadError.message || 'Unable to load lounge reports.')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    const timer = setInterval(() => load(controller.signal), REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [load])

  async function resolve(report, action) {
    setBusy(report.messageId)
    setConfirmBlock(null)
    setStatus(null)
    try {
      const response = await fetch(config.REST_API.Lounge.ResolveReport(report.messageId), {
        method: 'POST',
        headers: supervisorHeaders(),
        body: JSON.stringify({ action }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to update the report.')
      setStatus({ type: 'success', text: ACTION_LABELS[action] })
      notifyAuditLogUpdated()
    } catch (resolveError) {
      setStatus({ type: 'error', text: resolveError.message })
    } finally {
      setBusy(null)
      load()
    }
  }

  async function removeNickname(report) {
    setBusy(report.messageId)
    setStatus(null)
    try {
      const response = await fetch(config.REST_API.Lounge.PlayerNickname(report.senderPhone), { method: 'DELETE', headers: supervisorHeaders() })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to remove the nickname.')
      setStatus({ type: 'success', text: `Nickname removed. Players see ${report.senderName} again.` })
      notifyAuditLogUpdated()
    } catch (removeError) {
      setStatus({ type: 'error', text: removeError.message })
    } finally {
      setBusy(null)
      load()
    }
  }

  async function liftBlock(ban) {
    setBusy(ban.phone)
    setStatus(null)
    try {
      const response = await fetch(config.REST_API.Lounge.Ban(ban.phone), { method: 'DELETE', headers: supervisorHeaders() })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to lift the block.')
      setStatus({ type: 'success', text: `${ban.name} can chat again.` })
      notifyAuditLogUpdated()
    } catch (liftError) {
      setStatus({ type: 'error', text: liftError.message })
    } finally {
      setBusy(null)
      load()
    }
  }

  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="reports">Lounge Reports</StaffTitle></div>
      <p className="lounge-reports-intro">Messages that players reported in the game lounges and in P4P Chat. Nothing here needs action until a player reports it.</p>

      {status && <div className={`status-banner ${status.type}`} role="status">{status.text}</div>}
      {error && <div className="status-banner error" role="alert">{error}</div>}

      <section className="supervisor-audit-panel card-light" aria-label="Reported messages">
        <div className="supervisor-audit-heading">
          <h3>Reported messages</h3>
          <span className="secondary-badge">{loading ? 'Loading' : `${reports.length} open`}</span>
        </div>

        {!loading && !error && reports.length === 0 && (
          <p className="lounge-reports-empty">No open reports. All clear.</p>
        )}

        <div className="lounge-report-list">
          {reports.map((report) => (
            <article key={report.messageId} className="lounge-report-card">
              <div className="lounge-report-top">
                <div>
                  <strong>{report.senderName}</strong>
                  <span className="lounge-report-meta">{report.senderNickname && <>Nickname: {report.senderNickname} · </>}{report.senderPhone} · {placeName(report.game)} · sent {formatDate(report.sentAt)}</span>
                </div>
                <span className="lounge-report-count">{report.reportCount} {report.reportCount === 1 ? 'report' : 'reports'}</span>
              </div>

              {report.hasImage && <ReportedPhoto id={report.messageId} />}
              {report.body && <blockquote className="lounge-report-body">{report.body}</blockquote>}

              <p className="lounge-report-meta">
                Reported by {report.reporters}
                {report.reasons.length > 0 && <> · Reason: {report.reasons.join('; ')}</>}
                {report.senderBanned && <> · <em>Already blocked</em></>}
              </p>

              <div className="lounge-report-actions">
                {confirmBlock === report.messageId ? (
                  <>
                    <span>Remove this message and block {report.senderName} from all lounges and P4P Chat?</span>
                    <button type="button" className="danger" disabled={busy === report.messageId} onClick={() => resolve(report, 'remove_and_block')}>Yes, remove and block</button>
                    <button type="button" onClick={() => setConfirmBlock(null)}>Cancel</button>
                  </>
                ) : (
                  <>
                    <button type="button" disabled={busy === report.messageId} onClick={() => resolve(report, 'dismiss')}>Dismiss</button>
                    <button type="button" disabled={busy === report.messageId} onClick={() => resolve(report, 'remove')}>Remove message</button>
                    {report.senderNickname && <button type="button" disabled={busy === report.messageId} onClick={() => removeNickname(report)}>Remove nickname</button>}
                    {!report.senderBanned && (
                      <button type="button" className="danger" disabled={busy === report.messageId} onClick={() => setConfirmBlock(report.messageId)}>Remove and block player</button>
                    )}
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="supervisor-audit-panel card-light lounge-bans" aria-label="Blocked players">
        <div className="supervisor-audit-heading">
          <h3>Blocked from the lounge</h3>
          <span className="secondary-badge">{bans.length} blocked</span>
        </div>
        {bans.length === 0 ? (
          <p className="lounge-reports-empty">No players are blocked.</p>
        ) : (
          <ul className="lounge-ban-list">
            {bans.map((ban) => (
              <li key={ban.phone}>
                <div>
                  <strong>{ban.name}</strong>
                  <span className="lounge-report-meta">{ban.phone} · blocked by {ban.bannedBy} on {formatDate(ban.bannedAt)}</span>
                </div>
                <button type="button" disabled={busy === ban.phone} onClick={() => liftBlock(ban)}>Lift block</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AppLayout>
  )
}
