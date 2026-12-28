import { Fragment, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { CustomerUsageProfile } from './CustomerUsageProfile'
import { SupervisorMissionRewards } from './SupervisorMissionRewards'
import { PlayerFilters } from './PlayerFilters'
import { EMPTY_PLAYER_FILTERS } from '../../playerFilters'
import { Icon, StatusBadge, TierBadge } from './Icon'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import './DeletePlayer.css'
import './PlayerList.css'

function formatPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '')
  return digits.length === 11 && digits.startsWith('1')
    ? `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`
    : phone || '—'
}

function formatCurrency(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString(undefined, { timeZone: EASTERN_TIME_ZONE }) : '—'
}

function statusLabel(value) {
  return String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

const EXPORT_COLUMNS = [
  ['profileId', 'Profile ID'],
  ['name', 'Name'],
  ['phone', 'Phone'],
  ['email', 'Email'],
  ['playerMobileId', 'Player Mobile ID'],
  ['playerId', 'Player ID'],
  ['facebook', 'Facebook'],
  ['instagram', 'Instagram'],
  ['telegram', 'Telegram'],
  ['status', 'Approval Status'],
  ['submittedAt', 'Signup Date'],
  ['reviewedAt', 'Reviewed At'],
  ['reviewDecision', 'Review Decision'],
  ['reviewReviewer', 'Reviewed By'],
  ['rewardTier', 'Tier'],
  ['originalTier', 'Automatic Tier'],
  ['periodVolume', 'Deposits, Tier Period'],
  ['lifetimeVolume', 'Game Room Deposits (all time)'],
  ['transactionCount', 'Completed Transactions'],
  ['lastActivityAt', 'Last Activity Date'],
  ['buyTotal', 'Buy Total (completed)'],
  ['sendTotal', 'Send Total (completed)'],
  ['receiveTotal', 'Receive Total (completed)'],
  ['sellTotal', 'Sell Total (completed)'],
]

function csvCell(value) {
  const text = String(value ?? '')
  const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safeText.replaceAll('"', '""')}"`
}

function downloadCustomersCsv(customers) {
  const rows = [
    EXPORT_COLUMNS.map(([, label]) => csvCell(label)).join(','),
    ...customers.map((customer) => EXPORT_COLUMNS.map(([key]) => csvCell(customer[key])).join(',')),
  ]
  const blob = new Blob([`\uFEFF${rows.join('\r\n')}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `player-details-${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// `titled` is off on the Player Details page, which already has the name as its heading.
// The question after "Delete player" in a player's record, for the master account only.
function DeletePlayer({ customer, onDeleted, onClose }) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const boxRef = useRef(null)
  useEffect(() => { boxRef.current?.scrollIntoView({ block: 'nearest' }) }, [])

  const remove = async () => {
    setDeleting(true)
    setError('')
    try {
      const response = await fetch(config.REST_API.Supervisor.DeletePlayer(customer.phone), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${localStorage.getItem('p4p_supervisor_token')}` },
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to delete the player.')
      onDeleted(customer)
    } catch (problem) {
      setError(problem.message)
      setDeleting(false)
    }
  }

  return (
    <div className="player-delete" role="alertdialog" aria-label={`Delete ${customer.name}`} ref={boxRef}>
      <p>
        Delete <b>{customer.name}</b> ({formatPhone(customer.phone)}) for good? Their points, history, chats and posts in this game room are erased
        {Number(customer.lifetimeVolume) > 0 && <>, with <b>{formatCurrency(customer.lifetimeVolume)}</b> of deposits</>}. This cannot be undone. They can sign up again as a new player.
      </p>
      {error && <p className="player-delete-error" role="alert">{error}</p>}
      <div>
        <button type="button" className="is-delete" onClick={remove} disabled={deleting}>{deleting ? 'Deleting...' : 'Yes, delete'}</button>
        <button type="button" onClick={onClose} disabled={deleting}>Cancel</button>
      </div>
    </div>
  )
}

export function SupervisorCustomerDirectory({ titled = true }) {
  const [customers, setCustomers] = useState([])
  const [selectedPhone, setSelectedPhone] = useState('')
  const [filters, setFilters] = useState(EMPTY_PLAYER_FILTERS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState('')
  const [exportError, setExportError] = useState('')
  const [editForm, setEditForm] = useState({ name: '', email: '', playerMobileId: '', playerId: '' })
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileStatus, setProfileStatus] = useState({ type: 'idle', message: '' })
  const [changingStatus, setChangingStatus] = useState(false)
  const [deletedName, setDeletedName] = useState('')
  const [askingDelete, setAskingDelete] = useState(false)
  const isMaster = useIsMasterSupervisor()
  const selectedCustomer = customers.find((customer) => customer.phone === selectedPhone) || null
  const canEditProfile = selectedCustomer?.status === 'approved'

  useEffect(() => {
    setEditForm({
      name: selectedCustomer?.name || '',
      email: selectedCustomer?.email || '',
      playerMobileId: selectedCustomer?.playerMobileId || '',
      playerId: selectedCustomer?.playerId || '',
    })
    setProfileStatus({ type: 'idle', message: '' })
    setAskingDelete(false)
  }, [selectedPhone])

  useEffect(() => {
    const token = localStorage.getItem('p4p_supervisor_token')
    const controller = new AbortController()
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ''))
    const timer = setTimeout(() => fetch(`${config.REST_API.Supervisor.Customers}?${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to load players.')
        const loadedCustomers = data.customers || []
        setCustomers(loadedCustomers)
        setSelectedPhone((current) => loadedCustomers.some((customer) => customer.phone === current)
          ? current
          : '')
        setError('')
      })
      .catch((loadError) => {
        if (loadError.name !== 'AbortError') setError(loadError.message || 'Unable to load players.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      }), 250)
    setLoading(true)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [filters])

  useEffect(() => {
    if (!selectedCustomer) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setSelectedPhone('')
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [selectedCustomer])

  const updateFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }))
  const clearFilters = () => setFilters({ ...EMPTY_PLAYER_FILTERS })
  const updateEditForm = (key, value) => setEditForm((current) => ({ ...current, [key]: value }))

  const saveProfileChanges = async () => {
    if (!selectedCustomer || savingProfile) return
    setSavingProfile(true)
    setProfileStatus({ type: 'idle', message: '' })
    try {
      const token = localStorage.getItem('p4p_supervisor_token')
      const response = await fetch(config.REST_API.Review.GetApplicationByPhone(selectedCustomer.phone), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(editForm),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to save profile changes.')
      setCustomers((current) => current.map((customer) => (
        customer.phone === selectedCustomer.phone ? { ...customer, ...data.application } : customer
      )))
      setProfileStatus({ type: 'success', message: 'Profile changes saved.' })
      notifyAuditLogUpdated()
    } catch (saveError) {
      setProfileStatus({ type: 'error', message: saveError.message || 'Unable to save profile changes.' })
    } finally {
      setSavingProfile(false)
    }
  }

  const changeCustomerStatus = async () => {
    if (!selectedCustomer || changingStatus) return
    const nextStatus = selectedCustomer.status === 'approved' ? 'rejected' : 'approved'
    setChangingStatus(true)
    setProfileStatus({ type: 'idle', message: '' })
    try {
      const token = localStorage.getItem('p4p_supervisor_token')
      const response = await fetch(config.REST_API.Internal.CustomerStatus(selectedCustomer.phone), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ status: nextStatus }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data) throw new Error(data?.message || "Unable to update the player's status. Make sure the API server is running the latest code.")
      setCustomers((current) => current.map((customer) => (
        customer.phone === selectedCustomer.phone ? { ...customer, status: nextStatus } : customer
      )))
      setProfileStatus({ type: 'success', message: nextStatus === 'approved' ? 'Player approved.' : 'Player rejected.' })
      notifyAuditLogUpdated()
      notifyCustomerStatusUpdated()
    } catch (statusError) {
      setProfileStatus({ type: 'error', message: statusError.message || "Unable to update the player's status." })
    } finally {
      setChangingStatus(false)
    }
  }

  const onDeleted = (customer) => {
    setSelectedPhone('')
    setCustomers((current) => current.filter((item) => item.phone !== customer.phone))
    setDeletedName(customer.name)
    notifyAuditLogUpdated()
    notifyCustomerStatusUpdated()
  }

  const exportCustomers = async () => {
    setExporting('table')
    setExportError('')
    try {
      const token = localStorage.getItem('p4p_supervisor_token')
      const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ''))
      query.set('export', 'csv')
      const queryString = query.toString()
      const response = await fetch(`${config.REST_API.Supervisor.Customers}${queryString ? `?${queryString}` : ''}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to download the player list.')
      const rows = data.customers || []
      downloadCustomersCsv(rows)
    } catch (exportFailure) {
      setExportError(exportFailure.message || 'Unable to download the player list.')
    } finally {
      setExporting('')
    }
  }

  return (
    <section className="supervisor-customer-directory" aria-label="Player Details">
      <div className="supervisor-directory-panel card-light">
          <div className="supervisor-directory-heading">
            <div>
              {titled && <h3>Player Details</h3>}
              <p className="supervisor-directory-intro">Find a player to see their deposits, tier and history.</p>
            </div>
            <div className="supervisor-directory-actions">
              <span className="secondary-badge">{loading ? 'Loading' : customers.length}</span>
              <button type="button" className="ghost-link" onClick={exportCustomers} disabled={loading || Boolean(exporting)}>
                {exporting ? 'Downloading...' : 'Download player list'}
              </button>
            </div>
          </div>
          {deletedName && <div className="status-banner success" role="status">{deletedName} was deleted.</div>}
          {exportError && <div className="status-banner error" role="alert">{exportError}</div>}
          <PlayerFilters idPrefix="supervisor-player" filters={filters} onChange={updateFilter} onClear={clearFilters} />
          <div className="data-table-header">
            {loading ? 'Loading players...' : `Showing ${customers.length} player${customers.length === 1 ? '' : 's'}`}
          </div>
          {error && <div className="status-banner error">{error}</div>}
          <div className="table-scroll supervisor-directory-scroll">
            <table className="data-table supervisor-directory-table">
              <thead><tr><th>Name</th><th>Phone Number</th><th>Current Tier</th><th>Approval Status</th><th>Deposits, Tier Period</th><th>All-Time Deposits</th><th>Transactions</th><th>Last Activity</th><th>Signup Date</th></tr></thead>
              <tbody>
                {!loading && !error && customers.length === 0 && <tr><td colSpan="9">No players match these filters.</td></tr>}
                {customers.map((customer) => (
                  <Fragment key={customer.phone}>
                    <tr
                      className="supervisor-directory-customer-row"
                      tabIndex={0}
                      aria-selected={selectedPhone === customer.phone}
                      onClick={() => { setDeletedName(''); setSelectedPhone(customer.phone) }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          setSelectedPhone(customer.phone)
                        }
                      }}
                    >
                      <td>{customer.name}</td>
                      <td>{formatPhone(customer.phone)}</td>
                      <td><TierBadge label={customer.rewardTier} /></td>
                      <td><StatusBadge text={statusLabel(customer.status)} tone={customer.status === 'approved' ? 'green' : customer.status === 'rejected' ? 'red' : 'info'} /></td>
                      <td>{formatCurrency(customer.periodVolume)}</td>
                      <td>{formatCurrency(customer.lifetimeVolume)}</td>
                      <td>{customer.transactionCount}</td>
                      <td>{formatDate(customer.lastActivityAt)}</td>
                      <td>{formatDate(customer.submittedAt)}</td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
      </div>
      {selectedCustomer && (
        <div className="supervisor-customer-detail-overlay" onClick={() => setSelectedPhone('')}>
          <section
            className="supervisor-customer-detail-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="supervisor-customer-detail-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="supervisor-customer-detail-header">
              <div>
                <span className="detail-meta">Player record</span>
                <h3 id="supervisor-customer-detail-title">{selectedCustomer.name}</h3>
                <div className="supervisor-customer-detail-meta">
                  <span>{formatPhone(selectedCustomer.phone)}</span>
                  <StatusBadge text={statusLabel(selectedCustomer.status)} tone={selectedCustomer.status === 'approved' ? 'green' : selectedCustomer.status === 'rejected' ? 'red' : 'info'} />
                  {selectedCustomer.status !== 'left' && (
                    <button type="button" className="supervisor-status-toggle" onClick={changeCustomerStatus} disabled={changingStatus}>
                      {changingStatus ? 'Updating...' : selectedCustomer.status === 'approved' ? 'Mark Rejected' : 'Mark Approved'}
                    </button>
                  )}
                  {isMaster && <button type="button" className="player-delete-open" onClick={() => setAskingDelete(true)} disabled={askingDelete}><Icon name="trash" /> Delete player</button>}
                </div>
              </div>
              <button type="button" className="supervisor-customer-detail-close" aria-label="Close player details" onClick={() => setSelectedPhone('')}>
                <Icon name="x" />
              </button>
            </header>
            {isMaster && askingDelete && <DeletePlayer customer={selectedCustomer} onDeleted={onDeleted} onClose={() => setAskingDelete(false)} />}
            {canEditProfile && (
              <div className="supervisor-profile-edit">
                <label className="supervisor-profile-edit-field"><span>Name</span><input name="name" autoComplete="name" value={editForm.name} onChange={(event) => updateEditForm('name', event.target.value)} /></label>
                <label className="supervisor-profile-edit-field"><span>Email Address</span><input type="email" name="email" autoComplete="email" value={editForm.email} onChange={(event) => updateEditForm('email', event.target.value)} /></label>
                <label className="supervisor-profile-edit-field"><span>Player Mobile ID</span><input name="playerMobileId" autoComplete="off" value={editForm.playerMobileId} onChange={(event) => updateEditForm('playerMobileId', event.target.value)} /></label>
                <label className="supervisor-profile-edit-field"><span>Player ID</span><input name="playerId" autoComplete="off" value={editForm.playerId} onChange={(event) => updateEditForm('playerId', event.target.value)} /></label>
                <button type="button" className="supervisor-profile-save" onClick={saveProfileChanges} disabled={savingProfile}>
                  {savingProfile ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            )}
            {profileStatus.message && <div className={`status-banner ${profileStatus.type}`} role="alert">{profileStatus.message}</div>}
            <CustomerUsageProfile phone={selectedCustomer.phone} role="supervisor" />
            <SupervisorMissionRewards key={selectedCustomer.phone} phone={selectedCustomer.phone} />
          </section>
        </div>
      )}
    </section>
  )
}