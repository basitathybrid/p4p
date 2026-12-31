import { onBasicPages, staffPath, staffToken } from '../../staffRole'
import { mayOpenPage, useStaffAccess } from '../../staffAccess'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { StatusBadge, TierBadge } from '../ui/Icon'
import { TransactionFilters } from '../ui/TransactionFilters'
import { depositDaysText, EMPTY_TRANSACTION_FILTERS, transactionTone } from '../../playerFilters'
import { SupervisorAuditLog } from '../ui/SupervisorAuditLog'
import { TierPeriodForm } from '../ui/TierPeriodForm'
import { SupervisorWelcomeMonth } from '../ui/SupervisorWelcomeMonth'
import { StaffTierRules } from '../ui/TierRules'
import { useRoomFeatures } from '../../roomFeatures'
import { tierMap } from '../../data/roles'
import { transactionWord } from '../../transactionWords'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { cleanThresholdInput, thresholdsForEditing, thresholdsForSave } from '../../tierThresholds'
import { StaffTitle } from '../ui/PageTitle'
import { TierPicture } from '../ui/TierPicture'
import { MasterOnly } from '../ui/MasterOnly'
import { useIsMasterSupervisor, useMasterAccess } from '../../bannerAccess'
import { useRefreshes } from '../../live'

function supervisorHeaders() {
  const token = staffToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

const DEFAULT_THRESHOLDS = [
  { name: 'Bronze', minimum: 0 },
  { name: 'Silver', minimum: 5000 },
  { name: 'Gold', minimum: 10000 },
  { name: 'Diamond', minimum: 15000 },
]

function formatPhone(phone) {
  if (!phone) return ''
  if (phone.startsWith('+')) return phone
  const digits = phone.replace(/\D/g, '')
  return digits.length === 10 ? `+1${digits}` : `+${digits}`
}

function formatCurrency(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatActivityDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return `${date.toLocaleDateString('en-US', { timeZone: EASTERN_TIME_ZONE, year: 'numeric', month: 'short', day: 'numeric' })} ${date.toLocaleTimeString('en-US', { timeZone: EASTERN_TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true })}`
}

export function SupervisorAuditPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="audit">Audit Log</StaffTitle></div>
      <SupervisorAuditLog />
    </AppLayout>
  )
}

export function SupervisorTransactionsPage() {
  const [transactions, setTransactions] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pageCount: 1, total: 0 })
  const [depositTotal, setDepositTotal] = useState(null)
  const [filters, setFilters] = useState(EMPTY_TRANSACTION_FILTERS)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const filtered = Object.values(filters).some((value) => value.trim() !== '')

  // A new search or filter starts again from the first page.
  const updateFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }))
    setPage(1)
  }
  const clearFilters = () => {
    setFilters({ ...EMPTY_TRANSACTION_FILTERS })
    setPage(1)
  }

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value.trim() !== ''))
    query.set('page', page)
    // A short pause, so typing in the search box does not ask the server for every letter.
    const timer = setTimeout(() => fetch(`${config.REST_API.Supervisor.Transactions}?${query}`, {
      headers: supervisorHeaders(), signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to load transactions.')
        setTransactions(data.transactions)
        setPagination(data.pagination)
        setDepositTotal(data.depositTotal || null)
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) setError(loadError.message || 'Unable to load transactions.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      }), 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [page, filters])

  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="transactions">All Transactions</StaffTitle></div>
      <section className="supervisor-directory-panel transactions-panel card-light" aria-label="All transactions">
        <p className="supervisor-directory-intro">Every transaction from your P4P players, newest first.</p>
        <div className="transactions-today">
          <span>Completed game room deposits {depositTotal ? depositDaysText(depositTotal) : ''}</span>
          <strong>{depositTotal ? formatCurrency(depositTotal.amount) : '—'}</strong>
          <small>{depositTotal ? `${depositTotal.deposits.toLocaleString('en-US')} deposit${depositTotal.deposits === 1 ? '' : 's'} from P4P players, US Eastern time` : ''}</small>
        </div>
        <TransactionFilters filters={filters} onChange={updateFilter} onClear={clearFilters} />
        <div className="data-table-header">{loading ? 'Loading transactions...' : error ? '' : `${pagination.total.toLocaleString('en-US')} transaction${pagination.total === 1 ? '' : 's'}${filtered ? ' found' : ''}`}</div>
        {error && <div className="status-banner error" role="alert">{error}</div>}
        <div className="table-scroll supervisor-directory-scroll">
          <table className="data-table transactions-table">
            <thead><tr><th>Player</th><th>Amount (USD)</th><th>Status</th><th>Type</th><th>Date / Time</th><th>Amount (SATS)</th><th>Transaction System</th><th>GR Name</th><th>Transaction ID</th></tr></thead>
            <tbody>
              {!loading && !error && transactions.length === 0 && <tr><td colSpan="9">{filtered ? 'No transactions match your search or filters.' : 'No transactions have been recorded.'}</td></tr>}
              {!error && transactions.map((transaction) => (
                <tr key={transaction.transactionId}>
                  <td>{transaction.playerName || 'Unknown player'}<br /><small>{formatPhone(transaction.phone)}</small></td>
                  <td>{formatCurrency(transaction.amount)}</td>
                  <td><StatusBadge text={transactionWord(transaction.status)} tone={transactionTone(transaction.status)} /></td>
                  <td>{transactionWord(transaction.type)}</td>
                  <td>{formatActivityDate(transaction.transactionDate)}</td>
                  <td>{transaction.amountSats == null ? '—' : String(transaction.amountSats).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}</td>
                  <td>{transaction.transactionSystem || '—'}</td>
                  <td>{transaction.grName || '—'}</td>
                  <td>{transaction.transactionId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pagination.pageCount > 1 && (
          <div className="supervisor-audit-pagination">
            <button type="button" onClick={() => setPage(pagination.page - 1)} disabled={loading || pagination.page <= 1}>Previous</button>
            <span>Page {pagination.page} of {pagination.pageCount}</span>
            <button type="button" onClick={() => setPage(pagination.page + 1)} disabled={loading || pagination.page >= pagination.pageCount}>Next</button>
          </div>
        )}
      </section>
    </AppLayout>
  )
}

// The room's cashback rates, or null while loading and in rooms without cashback.
function useCashbackRates() {
  const features = useRoomFeatures('supervisor').features
  const available = features.cashback === true
  const [cashback, setCashback] = useState(null)
  useEffect(() => {
    if (!available) return undefined
    const controller = new AbortController()
    fetch(config.REST_API.Cashback.Settings, { headers: supervisorHeaders(), cache: 'no-store', signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then(setCashback)
      .catch(() => {})
    return () => controller.abort()
  }, [available])
  return available ? cashback : null
}

// How tiers work, for the grandmaster, the room's master and every other supervisor.
function SupervisorTierRules() {
  const isMaster = useMasterAccess()
  const { platformOwner } = useRoomFeatures('supervisor')
  const cashback = useCashbackRates()
  const refreshes = useRefreshes()
  const [data, setData] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch(config.REST_API.Tiers.Thresholds, { headers: supervisorHeaders(), signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((loaded) => { if (loaded?.success) setData(loaded) })
      .catch(() => {})
    return () => controller.abort()
  }, [refreshes])
  if (!data || isMaster === null) return null
  return <StaffTierRules who={onBasicPages() ? 'given' : platformOwner ? 'grandmaster' : isMaster ? 'master' : 'supervisor'} days={data.periodDays} tiers={data.thresholds} rates={cashback?.enabled ? cashback.rates : null} />
}

export function SupervisorTierManagement() {
  const access = useStaffAccess()
  const isMaster = useIsMasterSupervisor()
  const cashback = useCashbackRates()
  const [thresholds, setThresholds] = useState(() => thresholdsForEditing(DEFAULT_THRESHOLDS))
  const [approvedCustomers, setApprovedCustomers] = useState([])
  const [manualTierCustomers, setManualTierCustomers] = useState([])
  const [loadingThresholds, setLoadingThresholds] = useState(true)
  const [savingThresholds, setSavingThresholds] = useState(false)
  const [thresholdStatus, setThresholdStatus] = useState({ type: 'idle', message: '' })
  const [loadingCustomers, setLoadingCustomers] = useState(true)
  const [loadingManualTiers, setLoadingManualTiers] = useState(true)
  const [manualTierError, setManualTierError] = useState('')
  const [selectedCustomer, setSelectedCustomer] = useState('')
  const [selectedTier, setSelectedTier] = useState('Bronze')
  const [tierStatus, setTierStatus] = useState({ type: 'idle', message: '' })
  const [updatingTier, setUpdatingTier] = useState(false)
  const [revertingTierPhone, setRevertingTierPhone] = useState('')
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const customerPickerRef = useRef(null)
  const customerSearchRef = useRef(null)

  const filteredCustomers = useMemo(() => {
    const query = customerSearch.trim().toLowerCase()
    if (!query) return approvedCustomers
    const phoneQuery = query.replace(/\D/g, '')
    return approvedCustomers.filter((customer) => (
      `${customer.name || ''} ${customer.phone || ''}`.toLowerCase().includes(query)
      || Boolean(phoneQuery) && String(customer.phone || '').replace(/\D/g, '').includes(phoneQuery)
    ))
  }, [approvedCustomers, customerSearch])

  async function loadManualTierCustomers(signal) {
    setLoadingManualTiers(true)
    try {
      const response = await fetch(config.REST_API.Tiers.ManualTiers, { headers: supervisorHeaders(), signal })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to load manually changed tiers.')
      setManualTierCustomers(data.customers || [])
      setManualTierError('')
    } catch (error) {
      if (!signal?.aborted) setManualTierError(error.message || 'Unable to load manually changed tiers.')
    } finally {
      if (!signal?.aborted) setLoadingManualTiers(false)
    }
  }
  const [periodDays, setPeriodDays] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch(config.REST_API.Tiers.Thresholds, { headers: supervisorHeaders(), signal: controller.signal })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to load tier configuration.')
        setThresholds(thresholdsForEditing(data.thresholds))
        setPeriodDays(data.periodDays)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setThresholdStatus({ type: 'error', message: error.message || 'Unable to load tier configuration.' })
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingThresholds(false)
      })

    // The list to choose a player from. A basic user reads it where they read players.
    fetch(onBasicPages() ? config.REST_API.Supervisor.Customers : config.REST_API.Review.Applications, { headers: supervisorHeaders(), signal: controller.signal })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to load approved customers.')
        setApprovedCustomers((data.applications || data.customers || []).filter((application) => application.status === 'approved'))
      })
      .catch(() => {
        if (!controller.signal.aborted) setApprovedCustomers([])
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingCustomers(false)
      })

    loadManualTierCustomers(controller.signal)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!customerPickerOpen) return undefined
    customerSearchRef.current?.focus()
    const closeOnOutsideClick = (event) => {
      if (!customerPickerRef.current?.contains(event.target)) setCustomerPickerOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setCustomerPickerOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [customerPickerOpen])

  const saveThresholds = async () => {
    const checked = thresholdsForSave(thresholds)
    if (checked.error) {
      setThresholdStatus({ type: 'error', message: checked.error })
      return
    }
    setSavingThresholds(true)
    try {
      const response = await fetch(config.REST_API.Tiers.Thresholds, {
        method: 'PUT',
        headers: { ...supervisorHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ thresholds: checked.thresholds }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to save tier thresholds.')
      setThresholds(thresholdsForEditing(data.thresholds || checked.thresholds))
      setThresholdStatus({ type: 'success', message: 'Tier thresholds updated.' })
      notifyAuditLogUpdated()
    } catch (error) {
      setThresholdStatus({ type: 'error', message: error.message || 'Unable to save tier thresholds.' })
    } finally {
      setSavingThresholds(false)
    }
  }

  const updateCustomerTier = async () => {
    if (!selectedCustomer) return
    setUpdatingTier(true)
    try {
      const response = await fetch(config.REST_API.Tiers.CustomerTier(selectedCustomer), {
        method: 'POST',
        headers: { ...supervisorHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: selectedTier }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to update customer tier.')
      await loadManualTierCustomers()
      const shown = data.shownTier || selectedTier
      setTierStatus({ type: 'success', message: shown === selectedTier ? `The player is now ${selectedTier}.` : `Saved. The player stays ${shown} until their free days end.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setTierStatus({ type: 'error', message: error.message || 'Unable to update customer tier.' })
    } finally {
      setUpdatingTier(false)
    }
  }

  const revertCustomerTier = async (phone) => {
    setRevertingTierPhone(phone)
    try {
      const response = await fetch(config.REST_API.Tiers.RevertCustomerTier(phone), {
        method: 'POST',
        headers: supervisorHeaders(),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to revert customer tier.')
      await loadManualTierCustomers()
      setTierStatus({ type: 'success', message: `Customer returned to automatic ${data.tier} tier.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setTierStatus({ type: 'error', message: error.message || 'Unable to revert customer tier.' })
    } finally {
      setRevertingTierPhone('')
    }
  }

  return (
    <section className="threshold-panel card-light tier-configuration-panel" id="tier-configuration">
        <div className="threshold-header">
          <h3>Tier Thresholds</h3>
          <button className="edit-btn" onClick={saveThresholds} disabled={savingThresholds || loadingThresholds}>
            {savingThresholds ? 'Saving...' : 'Save Thresholds'}
          </button>
        </div>
        {thresholdStatus.message && <div className={`status-banner ${thresholdStatus.type}`} role={thresholdStatus.type === 'error' ? 'alert' : 'status'}>{thresholdStatus.message}</div>}
        <div className="threshold-list">
          {loadingThresholds && <p role="status">Loading tier thresholds...</p>}
          {!loadingThresholds && thresholds.map(({ name, minimum }) => (
            <div key={name} className="threshold-item">
              <TierPicture tier={name} />
              <div className="threshold-copy">
                <div className="threshold-name">
                  {name}
                  {cashback && <span className={`threshold-cashback${cashback.enabled ? '' : ' is-off'}`}>{cashback.rates[name]}% cashback</span>}
                </div>
                <div className="threshold-meta">Game room deposits in the player&apos;s {periodDays} days</div>
              </div>
              <input
                className="threshold-amount"
                aria-label={`${name} tier minimum game room deposits`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={minimum}
                onChange={(event) => {
                  const minimum = cleanThresholdInput(event.target.value)
                  setThresholdStatus({ type: 'idle', message: '' })
                  setThresholds((current) => current.map((tier) => tier.name === name ? { ...tier, minimum } : tier))
                }}
              />
            </div>
          ))}
        </div>
        {cashback && (
          <p className="threshold-cashback-note">
            <span>{cashback.enabled ? 'Players earn this cashback on every deposit. While a free tier is on, everyone earns at least its rate.' : 'Cashback is switched off, so players earn none now.'}</span>
            {mayOpenPage(access, staffPath('/supervisor/cashback')) && <Link to={staffPath('/supervisor/cashback?tab=settings')}>{isMaster ? 'Change cashback' : 'See cashback'}</Link>}
          </p>
        )}
        {periodDays && <TierPeriodForm days={periodDays} onSaved={setPeriodDays} />}
        {isMaster && <div className="tier-override-controls">
          <strong>Manual Customer Tier</strong>
          <p className="tier-override-hint">Move a player up or down. It stays until you change it back.</p>
          {tierStatus.message && <div className={`status-banner ${tierStatus.type}`} role={tierStatus.type === 'error' ? 'alert' : 'status'}>{tierStatus.message}</div>}
          <div className="tier-customer-picker" ref={customerPickerRef}>
            <button
              className="tier-customer-picker-trigger"
              type="button"
              aria-haspopup="dialog"
              aria-expanded={customerPickerOpen}
              onClick={() => {
                setCustomerSearch('')
                setCustomerPickerOpen((open) => !open)
              }}
            >
              <span>
                {approvedCustomers.find((customer) => customer.phone === selectedCustomer)?.name
                  || (loadingCustomers ? 'Loading approved customers...' : 'Select approved customer')}
              </span>
              <span className="tier-customer-picker-chevron" aria-hidden="true" />
            </button>
            {customerPickerOpen && (
              <div className="tier-customer-picker-dropdown" role="dialog" aria-label="Select approved customer">
                <input
                  className="tier-customer-picker-search"
                  ref={customerSearchRef}
                  type="search"
                  aria-label="Search approved customers"
                  placeholder="Search by name or phone"
                  value={customerSearch}
                  onChange={(event) => setCustomerSearch(event.target.value)}
                />
                <div className="tier-customer-picker-options" role="listbox" aria-label="Approved customers">
                  {filteredCustomers.length > 0 ? filteredCustomers.map((customer) => (
                    <button
                      key={customer.phone}
                      className="tier-customer-picker-option"
                      type="button"
                      role="option"
                      aria-selected={selectedCustomer === customer.phone}
                      onClick={() => {
                        setSelectedCustomer(customer.phone)
                        setCustomerPickerOpen(false)
                        setCustomerSearch('')
                      }}
                    >
                      <span>{customer.name}</span>
                      <small>{formatPhone(customer.phone)}</small>
                    </button>
                  )) : (
                    <div className="tier-customer-picker-empty">
                      {loadingCustomers ? 'Loading approved customers...' : approvedCustomers.length === 0 ? 'No approved customers.' : 'No customers found.'}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <select aria-label="Manual tier" value={selectedTier} onChange={(event) => setSelectedTier(event.target.value)}>
            {['Bronze', 'Silver', 'Gold', 'Diamond'].map((tier) => <option key={tier} value={tier}>{tier}</option>)}
          </select>
          <button className="edit-btn" onClick={updateCustomerTier} disabled={!selectedCustomer || updatingTier}>
            {updatingTier ? 'Updating...' : 'Update Tier'}
          </button>
        </div>}
        <div className="manual-tier-table-section">
          <h4>Manually Changed Tiers</h4>
          {manualTierError && <div className="status-banner error" role="alert">{manualTierError}</div>}
          <div className="table-scroll">
            <table className="data-table manual-tier-table">
              <thead><tr><th>Customer</th><th>Manual Tier</th><th>Original Tier (Usage)</th><th>Game Room Deposits</th><th>Last Activity</th><th>Changed By</th>{isMaster && <th>Action</th>}</tr></thead>
              <tbody>
                {!loadingManualTiers && !manualTierError && manualTierCustomers.length === 0 && <tr><td colSpan="7">No manually changed tiers.</td></tr>}
                {manualTierCustomers.map((customer) => (
                  <tr key={customer.phone}>
                    <td>{customer.name}<br /><small>{formatPhone(customer.phone)}</small></td>
                    <td><span className="manual-tier-cell"><TierBadge label={customer.rewardTier} /><small>{Number(customer.movedUp) ? '▲ Up' : '▼ Down'}</small></span></td>
                    <td><TierBadge label={customer.originalTier} /></td>
                    <td>{formatCurrency(customer.lifetimeVolume)}</td>
                    <td>{formatActivityDate(customer.lastActivityAt)}</td>
                    <td>{customer.changedBy || 'Unknown'}</td>
                    {isMaster && <td>
                      <button className="edit-btn" onClick={() => revertCustomerTier(customer.phone)} disabled={revertingTierPhone === customer.phone} title="Clear the manual override and resume automatic tier calculation">
                        {revertingTierPhone === customer.phone ? 'Reverting...' : 'Revert to Normal'}
                      </button>
                    </td>}
                  </tr>
                ))}
                {loadingManualTiers && <tr><td colSpan="7">Loading manual tier overrides...</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
    </section>
  )
}

export function SupervisorTierPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="tiers">Tier Configuration</StaffTitle></div>
      <SupervisorTierRules />
      <MasterOnly>
        <SupervisorWelcomeMonth />
        <SupervisorTierManagement />
      </MasterOnly>
    </AppLayout>
  )
}
