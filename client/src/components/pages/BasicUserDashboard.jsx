import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import config from '../../config'
import { initials } from '../../initials'
import { useProfilePicture } from '../../useProfilePicture'
import { CUSTOMER_STATUS_UPDATED_EVENT, notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { staffStats } from '../../staffSummary'
import welcomeBannerArt from '../../assets/play4perks-banner-art.png'
import { AppLayout, useIsCompactLayout } from '../layout/AppLayout'
import { mayUse, useStaffAccess } from '../../staffAccess'
import { useStaffRemembered } from '../../staffMemory'
import { BasicMobileHome } from '../ui/SupervisorMobileHome'
import { Icon, StatusBadge, TierBadge } from '../ui/Icon'
import { CustomerUsageProfile } from '../ui/CustomerUsageProfile'
import { PlayerFilters } from '../ui/PlayerFilters'
import { DisabledAccount } from '../ui/DisabledAccount'
import { EMPTY_PLAYER_FILTERS, playersWithStatus } from '../../playerFilters'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { TierPicture } from '../ui/TierPicture'
import { StaffTierRules } from '../ui/TierRules'
import { ReviewButton, ReviewField, ReviewNote, ReviewPlayer, ReviewTop } from '../ui/ReviewSheet'
import { StaffPushLine } from '../ui/StaffPush'
import { StaffTitle, TilePicture } from '../ui/PageTitle'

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

const DEFAULT_THRESHOLDS = [
  { name: 'Bronze', minimum: 0 },
  { name: 'Silver', minimum: 5000 },
  { name: 'Gold', minimum: 10000 },
  { name: 'Diamond', minimum: 15000 },
]

// The numbers at the top of the staff home; reloaded when a player is approved or rejected here.
function useStaffStats() {
  const [summary, setSummary] = useStaffRemembered('basic', 'summary')

  useEffect(() => {
    let active = true
    const load = () => {
      const token = localStorage.getItem('p4p_basic_token')
      fetch(config.REST_API.Basic.Summary, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => { if (active && data?.success) setSummary(data) })
        .catch(() => {})
    }
    load()
    window.addEventListener(CUSTOMER_STATUS_UPDATED_EVENT, load)
    return () => {
      active = false
      window.removeEventListener(CUSTOMER_STATUS_UPDATED_EVENT, load)
    }
  }, [setSummary])

  return { stats: staffStats(summary), waiting: Number(summary?.waiting) || 0 }
}

function StaffMobileHome() {
  return <BasicMobileHome {...useStaffStats()} />
}

// Staff see the tier thresholds read only; only supervisors change them (Tier Configuration).
function BasicTierThresholds({ withRules = false }) {
  const access = useStaffAccess()
  const [thresholds, setThresholds] = useState(DEFAULT_THRESHOLDS)
  const [periodDays, setPeriodDays] = useState(30)

  useEffect(() => {
    const token = localStorage.getItem('p4p_basic_token')
    fetch(config.REST_API.Tiers.Thresholds, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((response) => response.json())
      .then((data) => { if (data.success) { setThresholds(data.thresholds); setPeriodDays(data.periodDays) } })
      .catch(() => {})
  }, [])

  return (
    <>
    {withRules && <StaffTierRules who="basic" days={periodDays} tiers={thresholds} />}
    <section className="basic-threshold-panel card-light" aria-labelledby="basic-threshold-title">
      <div className="threshold-header">
        <h3 id="basic-threshold-title">Tier Thresholds</h3>
      </div>
      {!mayUse(access, 'change_tiers') && <p className="staff-view-only-note"><Icon name="lock" /> View only. Only the master account can change this.</p>}
      <div className="threshold-list basic-threshold-list">
        {thresholds.map((tier) => (
          <div key={tier.name} className="threshold-item basic-threshold-item">
            <div className="threshold-copy">
              <div className="threshold-name">{tier.name}</div>
              <div className="threshold-meta">Game room deposits in the player&apos;s {periodDays} days</div>
            </div>
            <div className="threshold-amount basic-threshold-amount is-read-only">{formatCurrency(tier.minimum)}</div>
          </div>
        ))}
      </div>
    </section>
    </>
  )
}

function BasicUserTable() {
  const location = useLocation()
  const navigate = useNavigate()
  const compact = useIsCompactLayout()
  // On phones and tablets a player opens as a screen of its own; swiping back returns to the list.
  const openedPhone = compact ? location.state?.opened || '' : ''
  const [customers, setCustomers] = useState([])
  const [selectedPhone, setSelectedPhone] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState(EMPTY_PLAYER_FILTERS)
  const [editForm, setEditForm] = useState({ name: '', email: '', playerMobileId: '', playerId: '' })
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileStatus, setProfileStatus] = useState({ type: 'idle', message: '' })
  const [changingStatus, setChangingStatus] = useState(false)
  const selectedCustomer = customers.find((customer) => customer.phone === selectedPhone) || null
  // The room's master may let this person see players without changing them.
  const access = useStaffAccess()
  const mayEdit = mayUse(access, 'edit_players')
  const canEditProfile = mayEdit && selectedCustomer?.status === 'approved'
  const canChangeStatus = mayEdit && selectedCustomer && selectedCustomer.status !== 'pending_review'

  useEffect(() => {
    setEditForm({
      name: selectedCustomer?.name || '',
      email: selectedCustomer?.email || '',
      playerMobileId: selectedCustomer?.playerMobileId || '',
      playerId: selectedCustomer?.playerId || '',
    })
    setProfileStatus({ type: 'idle', message: '' })
  }, [selectedPhone])

  useEffect(() => {
    const token = localStorage.getItem('p4p_basic_token')
    const controller = new AbortController()
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ''))
    const timer = setTimeout(() => fetch(`${config.REST_API.Basic.Customers}?${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to load players.')
        // Disabled accounts only show when they are asked for.
        const loadedCustomers = playersWithStatus(data.customers || [], filters.status)
        setCustomers(loadedCustomers)
        setSelectedPhone((current) => loadedCustomers.some((customer) => customer.phone === current)
          ? current
          : loadedCustomers[0]?.phone || '')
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

  const updateFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }))
  const clearFilters = () => setFilters({ ...EMPTY_PLAYER_FILTERS })
  const updateEditForm = (key, value) => setEditForm((current) => ({ ...current, [key]: value }))

  const saveProfileChanges = async () => {
    if (!selectedCustomer || savingProfile) return
    setSavingProfile(true)
    setProfileStatus({ type: 'idle', message: '' })
    try {
      const token = localStorage.getItem('p4p_basic_token')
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
      const token = localStorage.getItem('p4p_basic_token')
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

  const openPlayer = (phone) => {
    setSelectedPhone(phone)
    if (!compact) return
    navigate(location.pathname, { state: { opened: phone } })
    window.scrollTo(0, 0)
  }
  const field = (key, extra) => ({ value: editForm[key], onChange: (event) => updateEditForm(key, event.target.value), disabled: savingProfile, ...extra })
  const box = (key, icon, label, extra) => <ReviewField icon={icon} label={label} {...(canEditProfile ? { input: field(key, extra) } : { value: selectedCustomer?.[key] })} />
  const details = selectedCustomer && (
    <div className="rv">
      <div className="rv-body">
        <ReviewPlayer name={selectedCustomer.name} phone={formatPhone(selectedCustomer.phone)} status={selectedCustomer.disabled ? 'disabled' : selectedCustomer.status} />
        <DisabledAccount key={selectedCustomer.phone} customer={selectedCustomer} onOpened={({ phone }) => setCustomers((current) => current.map((customer) => (customer.phone === phone ? { ...customer, disabled: false } : customer)))} />
        {box('name', 'user', 'Name')}
        <ReviewField icon="phone" label="Phone Number" value={formatPhone(selectedCustomer.phone)} />
        {box('email', 'mail', 'Email Address', { type: 'email' })}
        {box('playerMobileId', 'card', 'Player Mobile ID')}
        {box('playerId', 'hash', 'Player ID', { inputMode: 'numeric' })}
        <ReviewField icon="layers" label="Tier" value={selectedCustomer.rewardTier} />
        {selectedCustomer.status === 'pending_review' && <ReviewNote>{mayUse(access, 'approve_players') ? 'Approve or reject this player on the Members Approval page.' : 'A supervisor approves or rejects this application.'}</ReviewNote>}
        {profileStatus.message && <div className={`status-banner ${profileStatus.type}`} role="alert">{profileStatus.message}</div>}
        {canChangeStatus && (
          <div className="rv-buttons">
            {canEditProfile && <ReviewButton tone="save" icon="check" onClick={saveProfileChanges} disabled={savingProfile}>{savingProfile ? 'Saving...' : 'Save'}</ReviewButton>}
            <ReviewButton tone={canEditProfile ? 'no' : 'yes'} icon={canEditProfile ? 'x' : 'check'} onClick={changeCustomerStatus} disabled={changingStatus}>{changingStatus ? 'Updating...' : canEditProfile ? 'Reject' : 'Approve'}</ReviewButton>
          </div>
        )}
      </div>
    </div>
  )

  if (openedPhone && openedPhone === selectedPhone && details) {
    return (
      <div className="rv-screen">
        <ReviewTop title="Player Details" onBack={() => navigate(-1)} />
        {details}
        <div className="profile-panel-card card-light rv-usage"><CustomerUsageProfile phone={selectedCustomer.phone} role="basic" disabled={selectedCustomer.disabled} /></div>
      </div>
    )
  }

  return (
    <div className="basic-user-layout">
      <div className="table-panel">
        <PlayerFilters idPrefix="staff-player" filters={filters} onChange={updateFilter} onClear={clearFilters} />

        <div className="data-table-header">
          {loading ? 'Loading players...' : `Showing ${customers.length} player${customers.length === 1 ? '' : 's'}`}
        </div>
        {error && <div className="status-banner error">{error}</div>}
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone Number</th>
                <th>Current Tier</th>
                <th>Approval Status</th>
                <th>Game Room Deposits</th>
                <th>Transactions</th>
                <th>Last Activity</th>
                <th>Signup Date</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {!loading && !error && customers.length === 0 && (
                <tr><td colSpan="9">No players match these filters.</td></tr>
              )}
              {customers.map((customer) => (
                <tr
                  key={customer.phone}
                  className={selectedPhone === customer.phone ? 'selected-customer-row' : ''}
                  tabIndex={0}
                  aria-selected={selectedPhone === customer.phone}
                  onClick={() => openPlayer(customer.phone)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      openPlayer(customer.phone)
                    }
                  }}
                >
                  <td>
                    <span className="customer-name-cell">
                      <span className="customer-table-avatar">{initials(customer.name)}</span>
                      {customer.name}
                    </span>
                  </td>
                  <td>{formatPhone(customer.phone)}</td>
                  <td><TierBadge label={customer.rewardTier} /></td>
                  <td><StatusBadge text={customer.disabled ? 'Disabled' : statusLabel(customer.status)} tone={customer.disabled ? 'red' : customer.status === 'approved' ? 'green' : customer.status === 'rejected' ? 'red' : 'info'} /></td>
                  <td>{formatCurrency(customer.lifetimeVolume)}</td>
                  <td>{customer.transactionCount}</td>
                  <td>{formatDate(customer.lastActivityAt)}</td>
                  <td>{formatDate(customer.submittedAt)}</td>
                  <td><button type="button" className="row-action" aria-label={`View ${customer.name} details`}>⋮</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {!compact && <aside className="profile-panel">
        <div className="profile-panel-card card-light">
          {details || <div className="panel-title-row"><h3>Select a player</h3></div>}
          {details && <div className="rv-usage"><CustomerUsageProfile phone={selectedCustomer.phone} role="basic" disabled={selectedCustomer.disabled} /></div>}
        </div>
      </aside>}
    </div>
  )
}

// The tiers behind the last four counts.
const TIER_ORDER = ['Bronze', 'Silver', 'Gold', 'Diamond']

export function BasicUserDashboard() {
  const access = useStaffAccess()
  const { stats, waiting } = useStaffStats()
  const { profileImage } = useProfilePicture('basic')
  const [profileImageFailed, setProfileImageFailed] = useState(false)

  useEffect(() => {
    setProfileImageFailed(false)
  }, [profileImage])

  return (
    <>
      <div className="page-header compact">
        <div className="basic-banner-copy">
          <div className="basic-profile-upload">
            {profileImage && !profileImageFailed
              ? <img src={profileImage} alt="Basic user profile" onError={() => setProfileImageFailed(true)} />
              : <TilePicture name="staff" className="banner-picture" />}
          </div>
          <div className="basic-banner-text">
            <span className="basic-banner-kicker">PayFe operations workspace</span>
            <h1>PayFe Basic User</h1>
            <p>View player details, rewards tiers, and transaction activity.</p>
          </div>
        </div>
        <div className="basic-banner-art" aria-hidden="true">
          <img src={welcomeBannerArt} alt="" />
        </div>
      </div>
      <div className="summary-grid five-up">
        {stats.map((card, index) => (
          <div className={`stat-compact ${card.tone}`} key={card.title}>
            {index === 0 ? <TilePicture name="approved" className="is-row" /> : <TierPicture tier={TIER_ORDER[index - 1]} />}
            <div className="mini-top">{card.title}</div>
            <div className="mini-value">{card.value}</div>
            <div className="mini-note">{card.percent}</div>
          </div>
        ))}
      </div>
      {mayUse(access, 'approve_players') && (
        <Link to="/basic-user/approvals" className="basic-waiting card-light">
          <TilePicture name="waiting" className="is-row" />
          <span>Waiting for Approval</span>
          <strong>{waiting}</strong>
          <Icon name="chevron" />
        </Link>
      )}
      {mayUse(access, 'edit_players') && (
        <div className="view-only-alert">
          <Icon name="info" /> Select an approved player to edit their details.
        </div>
      )}
      {mayUse(access, 'players') && <BasicUserTable />}
      {mayUse(access, 'tiers') && <BasicTierThresholds />}
</>
  )
}

// Phones and tablets get the supervisor-style tile home; the desktop home shows everything
// on one dashboard. Player Details and Rewards & Tiers also open on their own screen on every device.
export function BasicUserPage({ section }) {
  const mayEdit = mayUse(useStaffAccess(), 'edit_players')
  const isCompact = useIsCompactLayout()
  let content = <BasicUserDashboard />
  if (section === 'customers') {
    content = (
      <>
        <StaffTitle picture="players" className="basic-section-title">Player Details</StaffTitle>
        <p className="basic-section-intro">Find a player to see their deposits, tier and history.</p>
        {mayEdit && (
          <div className="view-only-alert">
            <Icon name="info" /> Select an approved player to edit their details.
          </div>
        )}
        <BasicUserTable />
      </>
    )
  } else if (section === 'tiers') {
    content = (
      <>
        <StaffTitle picture="tiers" className="basic-section-title">Rewards &amp; Tiers</StaffTitle>
        <BasicTierThresholds withRules />
      </>
    )
  } else if (isCompact) {
    content = <StaffMobileHome />
  }
  return <AppLayout route="basic">{!section && <StaffPushLine role="basic" />}{content}</AppLayout>
}
