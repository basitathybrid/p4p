import { tokenRole } from '../../staffRole'
import { useEffect, useRef, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated, CUSTOMER_STATUS_UPDATED_EVENT } from '../../auditEvents'
import { StaffBonus } from './BonusRules'
import { AddPoints } from './AddPoints'
import { AddGameRoom } from './AddGameRoom'
import { AssignRoom } from './AssignRoom'
import { BanPlayer } from './BanPlayer'
import { StatusBadge } from './Icon'
import { transactionTone } from '../../playerFilters'
import { transactionWord } from '../../transactionWords'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { shortDate } from '../../tierWelcome'

function formatCurrency(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString('en-US', {
    timeZone: EASTERN_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function statusLabel(status) {
  return String(status || '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function CustomerUsageProfile({ phone, role, disabled = false, onGone }) {
  const [profile, setProfile] = useState(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)
  const pageSelection = useRef({ phone, page: 1 })
  const currentPage = pageSelection.current.phone === phone ? pageSelection.current.page : 1

  useEffect(() => {
    const refresh = () => setRefreshVersion((current) => current + 1)
    window.addEventListener(CUSTOMER_STATUS_UPDATED_EVENT, refresh)
    return () => window.removeEventListener(CUSTOMER_STATUS_UPDATED_EVENT, refresh)
  }, [])

  useEffect(() => {
    if (!phone) {
      setProfile(null)
      setError('')
      return
    }

    const token = localStorage.getItem(`p4p_${tokenRole(role)}_token`)
    const controller = new AbortController()
    const signature = `${role}:${phone}:${currentPage}`
    let eventKey = pageSelection.current.signature === signature ? pageSelection.current.eventKey : ''
    if (!eventKey) {
      eventKey = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
      pageSelection.current = { ...pageSelection.current, signature, eventKey }
    }
    setLoading(true)
    setError('')

    fetch(`${config.REST_API.Internal.CustomerProfile(phone)}?page=${currentPage}&viewId=${encodeURIComponent(eventKey)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || "Unable to load this player's activity.")
        setProfile(data)
        if (role === 'supervisor' || role === 'basic') notifyAuditLogUpdated()
      })
      .catch((loadError) => {
        if (loadError.name !== 'AbortError') setError(loadError.message || "Unable to load this player's activity.")
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [phone, role, currentPage, refreshVersion])

  if (!phone) return null

  const usage = profile?.usage || {}
  const pagination = profile?.pagination || { page: currentPage, pageCount: 1, total: 0 }

  const changePage = (nextPage) => {
    pageSelection.current = { phone, page: nextPage }
    setPage(nextPage)
  }

  return (
    <section className="internal-profile-usage" aria-label="Player activity and transaction history">
      <div className="internal-profile-heading">
        <h4>Usage Summary</h4>
        {profile?.application?.status && (
          <StatusBadge
            text={disabled ? 'Disabled' : statusLabel(profile.application.status)}
            tone={disabled ? 'red' : profile.application.status === 'approved' ? 'green' : profile.application.status === 'rejected' ? 'red' : 'info'}
          />
        )}
      </div>

      {error && <div className="status-banner error">{error}</div>}
      <StaffBonus phone={phone} role={role} />
      {role === 'supervisor' && profile?.application && (
        <div className="ap-row" key={phone}>
          {!disabled && profile.application.status === 'approved' && <AddPoints phone={phone} name={profile.application.name} />}
          <AddGameRoom phone={phone} name={profile.application.name} />
          <AssignRoom phone={phone} name={profile.application.name} onGone={onGone} />
          <BanPlayer phone={phone} name={profile.application.name} />
        </div>
      )}
      <div className="summary-grid internal-usage-grid">
        <div><span>Current Tier</span><strong>{usage.rewardTier || 'Bronze'}</strong></div>
        <div><span>Game Room Deposits</span><strong>{formatCurrency(usage.lifetimeVolume)}</strong><small>All time</small></div>
        <div><span>Deposits, Current Tier Period</span><strong>{formatCurrency(usage.periodVolume)}</strong><small>{usage.periodEnds ? `Back to $0 after ${shortDate(usage.periodEnds)}` : 'Starts with the next deposit'}</small></div>
        <div><span>Completed Transactions</span><strong>{Number(usage.transactionCount || 0).toLocaleString()}</strong></div>
        <div><span>Last Activity</span><strong>{formatDate(usage.lastActivityAt)}</strong></div>
      </div>
      <h5 className="internal-totals-title">Completed transactions by type</h5>
      <div className="summary-grid internal-usage-grid">
        <div><span>Send Total</span><strong>{formatCurrency(usage.sendTotal)}</strong></div>
        <div><span>Receive Total</span><strong>{formatCurrency(usage.receiveTotal)}</strong></div>
      </div>

      <div className="internal-history-heading">
        <h4>Transaction History</h4>
        <span>{loading ? 'Loading...' : `${Number(pagination.total || 0).toLocaleString()} records`}</span>
      </div>
      <p className="internal-history-note">Only completed deposits to the game room count towards tier and rewards.</p>
      <div className="table-scroll internal-history-scroll">
        <table className="data-table internal-history-table">
          <thead>
            <tr><th>Date / Time</th><th>Type</th><th>Amount (USD)</th><th>Status</th><th>Amount (SATS)</th><th>Transaction System</th><th>GR Name</th><th>Transaction ID</th></tr>
          </thead>
          <tbody>
            {!loading && !error && (profile?.transactions || []).length === 0 && (
              <tr><td colSpan="8">No transactions yet.</td></tr>
            )}
            {(profile?.transactions || []).map((transaction) => (
              <tr key={transaction.transactionId}>
                <td>{formatDate(transaction.transactionDate)}</td>
                <td>{transactionWord(transaction.type)}</td>
                <td>{formatCurrency(transaction.amount)}</td>
                <td><StatusBadge text={transactionWord(transaction.status)} tone={transactionTone(transaction.status)} /></td>
                <td>{transaction.amountSats == null ? '—' : String(transaction.amountSats).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}</td>
                <td>{transaction.transactionSystem || '—'}</td>
                <td>{transaction.grName || '—'}</td>
                <td>{transaction.transactionId}</td>
              </tr>
            ))}
            {loading && <tr><td colSpan="8">Loading transactions...</td></tr>}
          </tbody>
        </table>
      </div>
      {pagination.pageCount > 1 && (
        <div className="internal-history-pagination">
          <button type="button" onClick={() => changePage(Math.max(1, currentPage - 1))} disabled={loading || currentPage <= 1}>Previous</button>
          <span>Page {pagination.page} of {pagination.pageCount}</span>
          <button type="button" onClick={() => changePage(Math.min(pagination.pageCount, currentPage + 1))} disabled={loading || currentPage >= pagination.pageCount}>Next</button>
        </div>
      )}
    </section>
  )
}