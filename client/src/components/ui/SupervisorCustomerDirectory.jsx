import { staffToken } from '../../staffRole'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import config from '../../config'
import { formatMoney } from '../../promos'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { CustomerUsageProfile } from './CustomerUsageProfile'
import { SupervisorMissionRewards } from './SupervisorMissionRewards'
import { PlayerFilterFields } from './PlayerFilters'
import { EMPTY_PLAYER_FILTERS, activeFilterCount, playersWithStatus, statusChips } from '../../playerFilters'
import { initials } from '../../initials'
import { Icon, StatusBadge } from './Icon'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { DisabledAccount } from './DisabledAccount'
import { PlayerNumber } from './PlayerNumber'
import { niceUsPhone } from '../../gameroomRequest'
import './DeletePlayer.css'
import './PlayerList.css'

export function formatPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '')
  return digits.length === 11 && digits.startsWith('1')
    ? `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`
    : phone || '—'
}

// "$30,700", with the cents only when there are any.
function shortCurrency(value) {
  const amount = Number(value || 0)
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
}

// "Dec 4", with the year only when it is not this one.
function shortDate(value) {
  if (!value) return '—'
  const year = (date) => date.toLocaleDateString('en-US', { timeZone: EASTERN_TIME_ZONE, year: 'numeric' })
  const date = new Date(value)
  return date.toLocaleDateString('en-US', { timeZone: EASTERN_TIME_ZONE, month: 'short', day: 'numeric', ...(year(date) === year(new Date()) ? {} : { year: 'numeric' }) })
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
  ['disabledAt', 'Disabled Since'],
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
  ['sendTotal', 'Send Total (completed)'],
  ['receiveTotal', 'Receive Total (completed)'],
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
        headers: { Authorization: `Bearer ${staffToken()}` },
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
        {Number(customer.lifetimeVolume) > 0 && <>, with <b>{formatMoney(Number(customer.lifetimeVolume))}</b> of deposits</>}. This cannot be undone. They can sign up again as a new player.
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
  // The Analytics page opens a player here.
  const [selectedPhone, setSelectedPhone] = useState(useLocation().state?.phone || '')
  const [filters, setFilters] = useState(EMPTY_PLAYER_FILTERS)
  // The status is picked here, not by the server, so every button can show its own number.
  const [status, setStatus] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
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
  const [newNumber, setNewNumber] = useState('')
  const [openedPhone, setOpenedPhone] = useState('')
  const isMaster = useIsMasterSupervisor()
  const selectedCustomer = customers.find((customer) => customer.phone === selectedPhone) || null
  const shown = playersWithStatus(customers, status)
  const activeFilters = activeFilterCount(filters)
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
    const token = staffToken()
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
      const token = staffToken()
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
      const token = staffToken()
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

  const onOpened = ({ phone }) => {
    setCustomers((current) => current.map((customer) => (customer.phone === phone ? { ...customer, disabled: false, disabledAt: null } : customer)))
    setOpenedPhone(phone)
  }

  const onNumberChanged = (newPhone) => {
    setCustomers((current) => current.map((customer) => (customer.phone === selectedPhone ? { ...customer, phone: newPhone, profileId: `profile-${newPhone}` } : customer)))
    setNewNumber(newPhone)
    setSelectedPhone(newPhone)
    notifyAuditLogUpdated()
  }

  const exportCustomers = async () => {
    setExporting('table')
    setExportError('')
    try {
      const token = staffToken()
      const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ''))
      query.set('export', 'csv')
      const queryString = query.toString()
      const response = await fetch(`${config.REST_API.Supervisor.Customers}${queryString ? `?${queryString}` : ''}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to download the player list.')
      downloadCustomersCsv(playersWithStatus(data.customers || [], status))
    } catch (exportFailure) {
      setExportError(exportFailure.message || 'Unable to download the player list.')
    } finally {
      setExporting('')
    }
  }

  return (
    <section className="supervisor-customer-directory" aria-label="Player Details">
      {titled && <h3 className="pl-title">Player Details</h3>}
      <div className="pl-top">
        <div className="pl-tools">
          <label className="pl-search">
            <Icon name="search" />
            <input type="search" name="player-search" autoComplete="off" aria-label="Search by name or phone" placeholder="Name or phone" value={filters.search} onChange={(event) => updateFilter('search', event.target.value)} />
          </label>
          <button type="button" className="pl-round" aria-label={activeFilters ? `Filters, ${activeFilters} in use` : 'Filters'} title="Filters" aria-expanded={filtersOpen} aria-controls="pl-filters" onClick={() => setFiltersOpen((open) => !open)}>
            <Icon name="filter" />
            {activeFilters > 0 && <span className="pl-round-count" aria-hidden="true">{activeFilters}</span>}
          </button>
          <button type="button" className={`pl-round ${exporting ? 'is-busy' : ''}`} aria-label={exporting ? 'Downloading the player list' : 'Download player list'} title="Download player list" onClick={exportCustomers} disabled={loading || Boolean(exporting)}>
            <Icon name="download" />
          </button>
        </div>
        <div className="pl-chips" role="group" aria-label="Show players by status">
          {statusChips(customers, status).map((chip) => (
            <button key={chip.value} type="button" className={chip.value === status ? 'is-on' : ''} aria-pressed={chip.value === status} onClick={() => setStatus(chip.value)}>
              {chip.label} <span>{loading && !customers.length ? '…' : chip.count}</span>
            </button>
          ))}
        </div>
      </div>
      {filtersOpen && (
        <div id="pl-filters" className="supervisor-directory-panel card-light pl-filters">
          <div className="player-filters filters-bar"><PlayerFilterFields idPrefix="supervisor-player" filters={filters} onChange={updateFilter} onClear={clearFilters} withStatus={false} open /></div>
        </div>
      )}
      {deletedName && <div className="status-banner success" role="status">{deletedName} was deleted.</div>}
      {exportError && <div className="status-banner error" role="alert">{exportError}</div>}
      {error && <div className="status-banner error" role="alert">{error}</div>}
      <p className="pl-sr" role="status">{loading ? 'Loading players' : `Showing ${shown.length} player${shown.length === 1 ? '' : 's'}`}</p>
      {shown.length === 0 && !error && <p className="pl-empty">{loading ? 'Loading players...' : 'No players here.'}</p>}
      {shown.length > 0 && (
        <table className="pl-table">
          <thead><tr><th>Player</th><th>Tier</th><th>Status</th><th>This tier period</th><th>All-time deposits</th><th>Transactions</th><th>Last activity</th><th>Signed up</th><th aria-hidden="true" /></tr></thead>
          <tbody>
            {shown.map((customer) => (
              <tr
                key={customer.phone}
                className="pl-row"
                data-tier={customer.rewardTier}
                tabIndex={0}
                aria-selected={selectedPhone === customer.phone}
                onClick={() => { setDeletedName(''); setNewNumber(''); setSelectedPhone(customer.phone) }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setNewNumber('')
                    setSelectedPhone(customer.phone)
                  }
                }}
              >
                <td className="pl-player">
                  <span className="pl-avatar" aria-hidden="true">{initials(customer.name)}</span>
                  <span className="pl-name"><b>{customer.name}</b><small>{formatPhone(customer.phone)}</small></span>
                </td>
                <td className="pl-tier">{customer.rewardTier}</td>
                <td className="pl-status" data-status={customer.disabled ? 'disabled' : customer.status}><span>{customer.disabled ? 'Disabled' : customer.status === 'pending_review' ? 'Pending' : statusLabel(customer.status)}</span></td>
                <td>{shortCurrency(customer.periodVolume)}</td>
                <td>{shortCurrency(customer.lifetimeVolume)}</td>
                <td>{customer.transactionCount}</td>
                <td>{shortDate(customer.lastActivityAt)}</td>
                <td>{shortDate(customer.submittedAt)}</td>
                <td className="pl-go" aria-hidden="true"><Icon name="chevron" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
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
                  <StatusBadge text={selectedCustomer.disabled ? 'Disabled' : statusLabel(selectedCustomer.status)} tone={selectedCustomer.disabled ? 'red' : selectedCustomer.status === 'approved' ? 'green' : selectedCustomer.status === 'rejected' ? 'red' : 'info'} />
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
            {newNumber === selectedPhone && <div className="status-banner success" role="status">The number is changed to {niceUsPhone(newNumber)}. We told the player in the app.</div>}
            <DisabledAccount key={`disabled-${selectedCustomer.phone}`} customer={selectedCustomer} onOpened={onOpened} />
            {openedPhone === selectedPhone && <div className="status-banner success" role="status">The account is open for 30 days. We told the player.</div>}
            {canEditProfile && <PlayerNumber key={`number-${selectedCustomer.phone}`} customer={selectedCustomer} onChanged={onNumberChanged} />}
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
            <CustomerUsageProfile phone={selectedCustomer.phone} role="supervisor" disabled={selectedCustomer.disabled} onGone={() => onDeleted(selectedCustomer)} />
            <SupervisorMissionRewards key={selectedCustomer.phone} phone={selectedCustomer.phone} />
          </section>
        </div>
      )}
    </section>
  )
}