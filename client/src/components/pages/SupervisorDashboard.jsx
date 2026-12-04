import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import * as XLSX from 'xlsx'
import roles, { tierMap } from '../../data/roles'
import config from '../../config'
import { useProfilePicture } from '../../useProfilePicture'
import welcomeBannerArt from '../../assets/play4perks-banner-art.png'
import { AppLayout, useIsPhoneLayout } from '../layout/AppLayout'
import { Icon, StatCard, StatusBadge, TierBadge } from '../ui/Icon'
import { SupervisorCustomerDirectory } from '../ui/SupervisorCustomerDirectory'
import { SupervisorAuditLog } from '../ui/SupervisorAuditLog'
import { SupervisorMobileHome } from '../ui/SupervisorMobileHome'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'

const SUPERVISOR_HEADERS = () => ({
  'Content-Type': 'application/json',
  'x-user-role': 'supervisor',
  ...(localStorage.getItem('p4p_supervisor_token')
    ? { Authorization: `Bearer ${localStorage.getItem('p4p_supervisor_token')}` }
    : {}),
})

const emptyDetails = {
  name: '',
  phone: '',
  email: '',
  playerMobileId: '',
  playerId: '',
  facebook: '',
  instagram: '',
  telegram: '',
  status: 'Pending Review',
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
  return `${date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })} ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}`
}

function formatSubmittedAt(value) {
  if (!value) return 'Submitted recently'
  return `Submitted on ${new Date(value).toLocaleString()}`
}

const CSV_COLUMNS = [
  ['name', 'Name'],
  ['phone', 'Phone'],
  ['email', 'Email'],
  ['playerMobileId', 'Player Mobile ID'],
  ['playerId', 'Player ID'],
  ['facebook', 'Facebook'],
  ['instagram', 'Instagram'],
  ['telegram', 'Telegram'],
  ['status', 'Status'],
  ['reviewedAt', 'Reviewed At'],
]

function buildApprovedCustomersWorkbook(rows) {
  const headers = CSV_COLUMNS.map(([, label]) => label)
  const worksheetRows = rows.map((row) =>
    Object.fromEntries(CSV_COLUMNS.map(([key, label]) => [
      label,
      key === 'phone'
        ? Number(String(row[key] || '').replace(/\D/g, ''))
        : key === 'reviewedAt' && row[key]
          ? new Date(row[key]).toLocaleString()
          : row[key] ?? '',
    ])),
  )
  const worksheet = XLSX.utils.json_to_sheet(worksheetRows, { header: headers })

  worksheetRows.forEach((_, index) => {
    const cell = worksheet[XLSX.utils.encode_cell({ r: index + 1, c: 1 })]
    if (cell) cell.z = '0'
  })

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Approved Customers')
  return workbook
}

const DASHBOARD_SECTIONS = ['approvals', 'workflow', 'customers', 'audit', 'uploads', 'tiers']
const MAIN_SECTIONS = ['approvals', 'reports', 'workflow', 'customers', 'audit']
const SIDE_SECTIONS = ['uploads', 'tiers']

function SupervisorTable({ onStatusCountsChange = () => {}, sections = DASHBOARD_SECTIONS }) {
  const location = useLocation()
  const show = (section) => sections.includes(section)
  const showMain = MAIN_SECTIONS.some(show)
  const showSide = SIDE_SECTIONS.some(show)
  const [applications, setApplications] = useState([])
  const [approvedCustomers, setApprovedCustomers] = useState([])
  const [selectedPhone, setSelectedPhone] = useState('')
  const [form, setForm] = useState(emptyDetails)
  const [status, setStatus] = useState({ type: 'idle', message: '' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadStats, setUploadStats] = useState(roles.supervisor.upload)
  const [uploadStatus, setUploadStatus] = useState({ type: 'idle', message: '', details: [] })
  const [statusCounts, setStatusCounts] = useState({ submitted: 0, pendingReview: 0, decided: 0, active: 0 })
  const [thresholds, setThresholds] = useState(DEFAULT_THRESHOLDS)
  const [savingThresholds, setSavingThresholds] = useState(false)
  const [thresholdStatus, setThresholdStatus] = useState({ type: 'idle', message: '' })
  const [selectedTierCustomer, setSelectedTierCustomer] = useState('')
  const [tierCustomerDropdownOpen, setTierCustomerDropdownOpen] = useState(false)
  const [tierCustomerSearch, setTierCustomerSearch] = useState('')
  const [selectedTier, setSelectedTier] = useState('Bronze')
  const [tierStatus, setTierStatus] = useState({ type: 'idle', message: '' })
  const [manualTierCustomers, setManualTierCustomers] = useState([])
  const [loadingManualTierCustomers, setLoadingManualTierCustomers] = useState(true)
  const [manualTierLoadError, setManualTierLoadError] = useState('')
  const [revertingTierPhone, setRevertingTierPhone] = useState('')
  const tierCustomerPickerRef = useRef(null)
  const tierCustomerSearchRef = useRef(null)

  const selectedApplication = useMemo(
    () => applications.find((item) => item.phone === selectedPhone) || null,
    [applications, selectedPhone],
  )

  const filteredTierCustomers = useMemo(() => {
    const query = tierCustomerSearch.trim().toLowerCase()
    if (!query) return approvedCustomers
    const phoneQuery = query.replace(/\D/g, '')
    return approvedCustomers.filter((customer) =>
      `${customer.name || ''} ${customer.phone || ''}`.toLowerCase().includes(query) ||
      Boolean(phoneQuery) && String(customer.phone || '').replace(/\D/g, '').includes(phoneQuery),
    )
  }, [approvedCustomers, tierCustomerSearch])

  useEffect(() => {
    if (!tierCustomerDropdownOpen) return undefined

    tierCustomerSearchRef.current?.focus()

    const closeOnOutsideClick = (event) => {
      if (!tierCustomerPickerRef.current?.contains(event.target)) {
        setTierCustomerDropdownOpen(false)
      }
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setTierCustomerDropdownOpen(false)
    }

    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [tierCustomerDropdownOpen])

  const playerIdError = useMemo(() => {
    if (!selectedApplication) return ''
    const raw = String(form.playerId || '').trim()
    if (!raw) return 'Player ID is required.'
    if (!/^\d{7}$/.test(raw) || Number(raw) <= 0) return 'Player ID must be a 7-digit number greater than 0.'
    return ''
  }, [selectedApplication, form.playerId])

  const missingRequiredFields = Boolean(selectedApplication) &&
    (Boolean(playerIdError) || !String(form.playerMobileId || '').trim())

  const missingApprovalFields = missingRequiredFields

  const loadApplications = async (preferredPhone) => {
    setLoading(true)

    try {
      const response = await fetch(config.REST_API.Review.Applications, {
        headers: SUPERVISOR_HEADERS(),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to load applications.')
      }

      const allApplications = data.applications || []
      const pendingApplications = allApplications.filter((item) => item.status === 'pending_review')

      setApplications(pendingApplications)
      setApprovedCustomers(allApplications.filter((item) => item.status === 'approved'))
      const nextStatusCounts = {
        submitted: allApplications.length,
        pendingReview: pendingApplications.length,
        decided: allApplications.filter((item) => item.status === 'approved' || item.status === 'rejected').length,
        active: allApplications.filter((item) => item.status === 'approved').length,
      }
      setStatusCounts(nextStatusCounts)
      onStatusCountsChange(nextStatusCounts)

      const requestedApplication = preferredPhone && allApplications.find((item) => item.phone === preferredPhone)
      const nextSelectedPhone = preferredPhone
        ? pendingApplications.some((item) => item.phone === preferredPhone) ? preferredPhone : ''
        : pendingApplications[0]?.phone || ''

      setSelectedPhone(nextSelectedPhone)
      setStatus(preferredPhone && !nextSelectedPhone
        ? { type: 'info', message: requestedApplication ? `This application is already ${requestedApplication.status}.` : 'This application is no longer available.' }
        : { type: 'idle', message: '' })
    } catch (error) {
      setApplications([])
      onStatusCountsChange({ submitted: 0, pendingReview: 0, decided: 0, active: 0 })
      setStatusCounts({ submitted: 0, pendingReview: 0, decided: 0, active: 0 })
      setSelectedPhone('')
      setStatus({ type: 'error', message: error.message || 'Unable to load pending applications.' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const phone = new URLSearchParams(location.search).get('application')
    loadApplications(phone)
    if (['#pending-applications', '#tier-configuration'].includes(location.hash)) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView()
    }
  }, [location.search, location.hash, location.key])

  useEffect(() => {
    fetch(config.REST_API.Tiers.Thresholds, { headers: SUPERVISOR_HEADERS() })
      .then((response) => response.json())
      .then((data) => { if (data.success) setThresholds(data.thresholds) })
      .catch(() => {})
  }, [])

  const loadManualTierCustomers = async () => {
    setLoadingManualTierCustomers(true)
    try {
      const response = await fetch(config.REST_API.Tiers.ManualTiers, { headers: SUPERVISOR_HEADERS() })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to load manually changed tiers.')
      setManualTierCustomers(data.customers || [])
      setManualTierLoadError('')
    } catch (error) {
      setManualTierLoadError(error.message || 'Unable to load manually changed tiers.')
    } finally {
      setLoadingManualTierCustomers(false)
    }
  }

  useEffect(() => {
    loadManualTierCustomers()
  }, [])

  const saveThresholds = async () => {
    setSavingThresholds(true)
    try {
      const response = await fetch(config.REST_API.Tiers.Thresholds, {
        method: 'PUT',
        headers: SUPERVISOR_HEADERS(),
        body: JSON.stringify({ thresholds }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to save tier thresholds.')
      setThresholdStatus({ type: 'success', message: 'Tier thresholds updated.' })
      notifyAuditLogUpdated()
    } catch (error) {
      setThresholdStatus({ type: 'error', message: error.message })
    } finally {
      setSavingThresholds(false)
    }
  }

  const updateCustomerTier = async () => {
    if (!selectedTierCustomer) return
    try {
      const response = await fetch(config.REST_API.Tiers.CustomerTier(selectedTierCustomer), {
        method: 'POST',
        headers: SUPERVISOR_HEADERS(),
        body: JSON.stringify({ tier: selectedTier }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to update customer tier.')
      await loadManualTierCustomers()
      setTierStatus({ type: 'success', message: 'Customer tier updated.' })
      notifyAuditLogUpdated()
    } catch (error) {
      setTierStatus({ type: 'error', message: error.message })
    }
  }

  const revertCustomerTier = async (phone) => {
    setRevertingTierPhone(phone)
    try {
      const response = await fetch(config.REST_API.Tiers.RevertCustomerTier(phone), {
        method: 'POST',
        headers: SUPERVISOR_HEADERS(),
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

  useEffect(() => {
    if (!selectedApplication) {
      setForm(emptyDetails)
      return
    }

    setForm({
      name: selectedApplication.name || '',
      phone: formatPhone(selectedApplication.phone),
      email: selectedApplication.email || '',
      playerMobileId: selectedApplication.playerMobileId || '',
      playerId: selectedApplication.playerId || '',
      facebook: selectedApplication.facebook || '',
      instagram: selectedApplication.instagram || '',
      telegram: selectedApplication.telegram || '',
      status: selectedApplication.status === 'pending_review' ? 'Pending Review' : selectedApplication.status,
    })
  }, [selectedApplication])

  const handleChange = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  const selectApplication = async (phone) => {
    setSelectedPhone(phone)
    try {
      const response = await fetch(config.REST_API.Review.GetApplicationByPhone(phone), {
        headers: SUPERVISOR_HEADERS(),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to load application details.')
      notifyAuditLogUpdated()
      setApplications((current) => current.map((application) => (
        application.phone === phone ? data.application : application
      )))
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Unable to load application details.' })
    }
  }

  const saveApplicationDetails = async (phone) => {
    const response = await fetch(config.REST_API.Review.GetApplicationByPhone(phone), {
      method: 'PATCH',
      headers: SUPERVISOR_HEADERS(),
      body: JSON.stringify({
        name: form.name,
        email: form.email,
        playerMobileId: form.playerMobileId,
        playerId: form.playerId,
        facebook: form.facebook,
        instagram: form.instagram,
        telegram: form.telegram,
      }),
    })
    const data = await response.json()

    if (!response.ok) {
      throw new Error(data.message || 'Unable to save application changes.')
    }

    return data
  }

  const handleDecision = async (decision) => {
    if (!selectedApplication) return

    if (decision === 'approved' && missingApprovalFields) {
      setStatus({
        type: 'error',
        message: 'Player ID and Player Mobile ID are required before an application can be approved.',
      })
      return
    }

    setSaving(true)
    setStatus({ type: 'idle', message: '' })

    try {
      // Persist any edits the supervisor made before recording the decision.
      await saveApplicationDetails(selectedApplication.phone)

      const response = await fetch(config.REST_API.Review.SubmitDecision(selectedApplication.phone), {
        method: 'POST',
        headers: SUPERVISOR_HEADERS(),
        body: JSON.stringify({
          decision,
          reviewer: roles.supervisor.user.name,
        }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || `Unable to mark application ${decision}.`)
      }

      await loadApplications()
      notifyCustomerStatusUpdated()
      setStatus({ type: 'success', message: `Application ${decision}. SMS notification ${data.sms?.mode === 'twilio' ? 'sent' : 'mocked'}.` })
    } catch (error) {
      setStatus({ type: 'error', message: error.message || `Unable to mark application ${decision}.` })
    } finally {
      setSaving(false)
    }
  }

  const handleExportApproved = async () => {
    setExporting(true)
    setStatus({ type: 'idle', message: '' })

    try {
      const response = await fetch(`${config.REST_API.Review.Applications}?status=approved&export=xlsx`, {
        headers: SUPERVISOR_HEADERS(),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to load approved applications.')
      }

      const approvedApplications = data.applications || []

      if (approvedApplications.length === 0) {
        setStatus({ type: 'error', message: 'No approved applications to export.' })
        return
      }

      const timestamp = new Date().toISOString().slice(0, 10)
      const workbook = buildApprovedCustomersWorkbook(approvedApplications)
      XLSX.writeFile(workbook, `approved-customers-${timestamp}.xlsx`)
      setStatus({ type: 'success', message: `Exported ${approvedApplications.length} approved customer(s).` })
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Unable to export approved applications.' })
    } finally {
      setExporting(false)
    }
  }

  const handleTransactionUpload = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setUploading(true)
    setUploadStatus({ type: 'idle', message: '', details: [] })

    try {
      const isExcel = /\.(xlsx|xls)$/i.test(file.name)
      const workbook = isExcel ? XLSX.read(await file.arrayBuffer(), { type: 'array' }) : null
      const csv = isExcel
        ? XLSX.utils.sheet_to_csv(workbook.Sheets[workbook.SheetNames[0]])
        : await file.text()
      const response = await fetch(config.REST_API.Uploads.Transactions, {
        method: 'POST',
        headers: { ...SUPERVISOR_HEADERS(), 'Content-Type': 'text/csv' },
        body: csv,
      })
      const data = await response.json()

      if (!response.ok) {
        setUploadStatus({
          type: 'error',
          message: data.message || 'Unable to process transaction upload.',
          details: data.code === 'INVALID_HEADERS'
            ? [`Required columns: ${data.expectedHeaders.join(', ')}.`, `Columns found: ${data.receivedHeaders.length ? data.receivedHeaders.join(', ') : 'none'}.`]
            : [],
        })
        return
      }

      setUploadStats({
        fileName: file.name,
        uploadedAt: new Date().toLocaleString(),
        rows: data.totals.imported,
        skipped: data.totals.duplicates,
        unmatched: data.totals.unmatched,
      })
      setUploadStatus({
        type: 'success',
        message: `Imported ${data.totals.imported} transaction(s).`,
        details: [`${data.totals.duplicates} duplicate(s) skipped, ${data.totals.unmatched} unmatched, ${data.totals.invalid} invalid.`],
      })
      await loadManualTierCustomers()
      notifyAuditLogUpdated()
    } catch (error) {
      setUploadStatus({ type: 'error', message: error.message || 'Unable to process transaction upload.', details: [] })
    } finally {
      setUploading(false)
    }
  }

  const workflow = [
    { label: 'Submitted', count: String(statusCounts.submitted), active: statusCounts.submitted > 0 },
    { label: 'Pending Supervisor Review', count: String(statusCounts.pendingReview), active: statusCounts.pendingReview > 0 },
    { label: 'Approved / Rejected', count: String(statusCounts.decided), active: statusCounts.decided > 0 },
    { label: 'Active & Eligible', count: String(statusCounts.active), active: statusCounts.active > 0 },
  ]

  if (!showMain && !showSide) return null

  return (
    <>
    <div className={`supervisor-layout ${showMain && showSide ? '' : 'supervisor-layout-single'}`}>
      {showMain && (
      <div className="supervisor-main">
        {show('approvals') && (
        <>
        <div className="supervisor-queue card-light" id="pending-applications">
          <div className="section-title-row">
            <h3>Pending Applications</h3>
            <span className="secondary-badge">{applications.length}</span>
            <button className="ghost-link" onClick={handleExportApproved} disabled={exporting}>
              {exporting ? 'Exporting…' : 'Export Approved (Excel)'}
            </button>
          </div>
          {status.message && (
            <div className={`status-banner ${status.type}`}>{status.message}</div>
          )}
          <div className="queue-list">
            {!loading && applications.length === 0 && (
              <div className="queue-item queue-empty">
                <div className="queue-copy">
                  <div className="queue-name">No applications pending review</div>
                  <div className="queue-meta">Verified applications will appear here after SMS confirmation.</div>
                </div>
              </div>
            )}
            {applications.map((item) => (
              <button
                key={item.phone}
                type="button"
                className="queue-item"
                onClick={() => selectApplication(item.phone)}
              >
                <div className="queue-avatar">{item.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</div>
                <div className="queue-copy">
                  <div className="queue-name">{item.name}</div>
                  <div className="queue-phone">{formatPhone(item.phone)}</div>
                  <div className="queue-meta">{formatSubmittedAt(item.submittedAt)}</div>
                </div>
                <span className="chevron-btn"><Icon name="chevron" /></span>
              </button>
            ))}
          </div>
          <button className="ghost-link">View all pending applications</button>
        </div>

        <div className="supervisor-details card-light">
          <div className="detail-meta">Application Details</div>
          <div className="detail-name-row">
            <div className="detail-avatar">{form.name ? form.name.split(' ').map((part) => part[0]).slice(0, 2).join('') : '--'}</div>
            <div>
              <h3>{form.name || 'No application selected'}</h3>
              <div>{form.phone || 'Select a pending application'}</div>
            </div>
          </div>
          <div className="detail-grid">
            <label>
              <span>Name</span>
              <input name="name" autoComplete="name" value={form.name} onChange={handleChange} disabled={!selectedApplication || saving} />
            </label>
            <div><span>Phone Number</span><strong>{form.phone || '-'}</strong></div>
            <label>
              <span>Email Address</span>
              <input name="email" type="email" autoComplete="email" value={form.email} onChange={handleChange} disabled={!selectedApplication || saving} />
            </label>
            <label>
              <span>Player Mobile ID</span>
              <input name="playerMobileId" autoComplete="off" value={form.playerMobileId} onChange={handleChange} disabled={!selectedApplication || saving} />
            </label>
            <label>
              <span>Player ID</span>
              <input type="number" name="playerId" autoComplete="off" value={form.playerId} onChange={handleChange} min="1" step="1" className={playerIdError ? 'input-error' : ''} disabled={!selectedApplication || saving} />
              {playerIdError && <span className="field-error-msg">{playerIdError}</span>}
            </label>
            <label>
              <span>Facebook Link</span>
              <input name="facebook" autoComplete="off" value={form.facebook} onChange={handleChange} disabled={!selectedApplication || saving} />
            </label>
            <label>
              <span>Instagram Handle</span>
              <input name="instagram" autoComplete="off" value={form.instagram} onChange={handleChange} disabled={!selectedApplication || saving} />
            </label>
            <label>
              <span>Telegram ID</span>
              <input name="telegram" autoComplete="off" value={form.telegram} onChange={handleChange} disabled={!selectedApplication || saving} />
            </label>
            <div><span>Status</span><strong>{form.status}</strong></div>
          </div>
          {missingRequiredFields && (
            <div className="field-error">Player ID (7-digit number) and Player Mobile ID are required before this application can be approved.</div>
          )}
          <div className="approval-actions">
            <button
              className="approve-btn"
              onClick={() => handleDecision('approved')}
              disabled={!selectedApplication || saving || missingApprovalFields}
            >
              Approve
            </button>
            <button className="reject-btn" onClick={() => handleDecision('rejected')} disabled={!selectedApplication || saving}>Reject</button>
          </div>
        </div>
        </>
        )}

        {show('reports') && (
          <div className="supervisor-reports-panel card-light">
            <div className="section-title-row">
              <h3>Approved Customers Export</h3>
              <button className="ghost-link" onClick={handleExportApproved} disabled={exporting}>
                {exporting ? 'Exporting…' : 'Export Approved (Excel)'}
              </button>
            </div>
            <p className="supervisor-reports-copy">Download every approved customer as an Excel spreadsheet.</p>
            {status.message && (
              <div className={`status-banner ${status.type}`}>{status.message}</div>
            )}
          </div>
        )}

        {show('workflow') && (
        <div className="workflow-panel card-light">
          <div className="workflow-head">Application Status & Workflow</div>
          <div className="workflow-steps">
            {workflow.map((step) => (
              <div key={step.label} className={`workflow-step ${step.active ? 'active' : ''}`}>
                <div className="step-dot" aria-label={step.active ? 'Records present' : 'No records'} title={step.active ? 'Records present' : 'No records'}>
                  {step.active ? '✓' : '–'}
                </div>
                <div className="step-count">{step.count}</div>
                <div className="step-name">{step.label}</div>
              </div>
            ))}
          </div>
        </div>
        )}
        {show('customers') && <SupervisorCustomerDirectory />}
        {show('audit') && <SupervisorAuditLog />}
      </div>
      )}

      {showSide && (
      <div className="supervisor-side">
        {show('uploads') && (
        <div className="upload-panel card-light">
          <div className="upload-header">
            <h3>P3M Upload</h3>
          </div>
          <div className="upload-zone">
            <div className="upload-illustration"><Icon name="upload" /></div>
            <div className="upload-prompt">Drag and drop a CSV or Excel file here</div>
            <label className="approve-btn" htmlFor="transaction-upload">{uploading ? 'Uploading...' : 'Choose File'}</label>
            <input id="transaction-upload" type="file" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" onChange={handleTransactionUpload} hidden disabled={uploading} />
          </div>
          {uploadStatus.message && (
            <div className={`status-banner ${uploadStatus.type}`}>
              <strong>{uploadStatus.message}</strong>
              {uploadStatus.details.map((detail) => <div key={detail}>{detail}</div>)}
            </div>
          )}
          <ul className="upload-list">
            <li>Source: P3M CSV file containing last 24 hours of transactions.</li>
            <li>Required columns: Phone Number, Transaction ID (Unique ID), Transaction Type, Transaction Date/Time, Transaction Amount (USD), Transaction Amount (SATS), Transaction Status, Transaction System, GR Name.</li>
            <li>Match on Phone Number only.</li>
            <li>Skip duplicate transactions.</li>
            <li>Only transactions for approved profiles will be processed.</li>
          </ul>
          <div className="upload-stats">
            <div><span>File Name</span><strong>{uploadStats.fileName}</strong></div>
            <div><span>Upload Date</span><strong>{uploadStats.uploadedAt}</strong></div>
            <div><span>New Transactions Added</span><strong>{uploadStats.rows}</strong></div>
            <div><span>Duplicates Skipped</span><strong>{uploadStats.skipped}</strong></div>
            <div><span>Unmatched Phone Numbers</span><strong>{uploadStats.unmatched}</strong></div>
          </div>
          <button className="ghost-link block-link">View upload history</button>
        </div>
        )}

        {show('tiers') && (
        <div className="threshold-panel card-light" id="tier-configuration">
          <div className="threshold-header">
            <h3>Lifetime Tier Thresholds</h3>
            <button className="edit-btn" onClick={saveThresholds} disabled={savingThresholds}>
              {savingThresholds ? 'Saving...' : 'Save Thresholds'}
            </button>
          </div>
          {thresholdStatus.message && (
            <div className={`status-banner ${thresholdStatus.type}`}>{thresholdStatus.message}</div>
          )}
          <div className="threshold-list">
            {thresholds.map(({ name, minimum }) => (
              <div key={name} className="threshold-item">
                <div className={`threshold-icon ${tierMap[name] || 'tier-default'}`}><Icon name="star" /></div>
                <div className="threshold-copy">
                  <div className="threshold-name">{name}</div>
                  <div className="threshold-meta">Lifetime volume minimum</div>
                </div>
                <input
                  className="threshold-amount"
                  type="number"
                  min="0"
                  value={minimum}
                  onChange={(event) => setThresholds((current) => current.map((tier) => tier.name === name ? { ...tier, minimum: Number(event.target.value) } : tier))}
                />
              </div>
            ))}
          </div>
          <div className="tier-override-controls">
            <strong>Manual Customer Tier</strong>
            {tierStatus.message && (
              <div className={`status-banner ${tierStatus.type}`}>{tierStatus.message}</div>
            )}
            <div className="tier-customer-picker" ref={tierCustomerPickerRef}>
              <button
                className="tier-customer-picker-trigger"
                type="button"
                aria-haspopup="dialog"
                aria-expanded={tierCustomerDropdownOpen}
                onClick={() => {
                  setTierCustomerSearch('')
                  setTierCustomerDropdownOpen((open) => !open)
                }}
              >
                <span>
                  {approvedCustomers.find((customer) => customer.phone === selectedTierCustomer)?.name || 'Select approved customer'}
                </span>
                <span className="tier-customer-picker-chevron" aria-hidden="true" />
              </button>
              {tierCustomerDropdownOpen && (
                <div className="tier-customer-picker-dropdown" role="dialog" aria-label="Select approved customer">
                  <input
                    className="tier-customer-picker-search"
                    ref={tierCustomerSearchRef}
                    type="search"
                    aria-label="Search approved customers"
                    placeholder="Search by name or phone"
                    value={tierCustomerSearch}
                    onChange={(event) => setTierCustomerSearch(event.target.value)}
                  />
                  <div className="tier-customer-picker-options" role="listbox" aria-label="Approved customers">
                    {filteredTierCustomers.length > 0 ? filteredTierCustomers.map((customer) => (
                      <button
                        key={customer.phone}
                        className="tier-customer-picker-option"
                        type="button"
                        role="option"
                        aria-selected={selectedTierCustomer === customer.phone}
                        onClick={() => {
                          setSelectedTierCustomer(customer.phone)
                          setTierCustomerDropdownOpen(false)
                          setTierCustomerSearch('')
                        }}
                      >
                        <span>{customer.name}</span>
                        <small>{formatPhone(customer.phone)}</small>
                      </button>
                    )) : (
                      <div className="tier-customer-picker-empty">
                        {approvedCustomers.length === 0 ? 'No approved customers.' : 'No customers found.'}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            <select value={selectedTier} onChange={(event) => setSelectedTier(event.target.value)}>
              {['Bronze', 'Silver', 'Gold', 'Diamond'].map((tier) => <option key={tier} value={tier}>{tier}</option>)}
            </select>
            <button className="edit-btn" onClick={updateCustomerTier} disabled={!selectedTierCustomer}>Update Tier</button>
          </div>
          <div className="manual-tier-table-section">
            <h4>Manually Changed Tiers</h4>
            {manualTierLoadError && <div className="status-banner error">{manualTierLoadError}</div>}
            <div className="table-scroll">
              <table className="data-table manual-tier-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Manual Tier</th>
                    <th>Original Tier (Usage)</th>
                    <th>Lifetime Volume</th>
                    <th>Last Activity</th>
                    <th>Changed By</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {!loadingManualTierCustomers && !manualTierLoadError && manualTierCustomers.length === 0 && (
                    <tr><td colSpan="7">No manually changed tiers.</td></tr>
                  )}
                  {manualTierCustomers.map((customer) => (
                    <tr key={customer.phone}>
                      <td>{customer.name}<br /><small>{formatPhone(customer.phone)}</small></td>
                      <td><TierBadge label={customer.rewardTier} /></td>
                      <td><TierBadge label={customer.originalTier} /></td>
                      <td>{formatCurrency(customer.lifetimeVolume)}</td>
                      <td>{formatActivityDate(customer.lastActivityAt)}</td>
                      <td>{customer.changedBy || 'Unknown'}</td>
                      <td>
                        <button
                          className="edit-btn"
                          onClick={() => revertCustomerTier(customer.phone)}
                          disabled={revertingTierPhone === customer.phone}
                          title="Clear the manual override and resume automatic tier calculation"
                        >
                          {revertingTierPhone === customer.phone ? 'Reverting...' : 'Revert to Normal'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {loadingManualTierCustomers && <tr><td colSpan="7">Loading manual tier overrides...</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        )}
      </div>
      )}
    </div>
    </>
  )
}

export function SupervisorDashboard() {
  const location = useLocation()
  const isPhone = useIsPhoneLayout()
  const [statusCounts, setStatusCounts] = useState({ submitted: 0, pendingReview: 0, decided: 0, active: 0 })
  const { profileImage } = useProfilePicture('supervisor')

  const stats = [
    {
      ...roles.supervisor.stats[0],
      value: String(statusCounts.pendingReview),
      note: statusCounts.pendingReview ? 'Requires your review' : 'Queue is clear',
    },
    {
      ...roles.supervisor.stats[1],
      value: String(statusCounts.active),
      note: statusCounts.active ? 'Approved & active today' : 'No approved customers yet',
    },
    roles.supervisor.stats[2],
    roles.supervisor.stats[3],
    {
      ...roles.supervisor.stats[4],
      value: String(statusCounts.active),
      note: 'All time',
    },
  ]

  if (isPhone) {
    // Old links (e.g. supervisor notifications) point at sections of the dashboard;
    // on phones those sections live on their own pages.
    if (new URLSearchParams(location.search).get('application') || location.hash === '#pending-applications') {
      return <Navigate to={`/supervisor/approvals${location.search}`} replace />
    }
    if (location.hash === '#tier-configuration') {
      return (
        <>
          <div className="page-header compact"><h1>Tier Thresholds</h1></div>
          <SupervisorTable sections={['tiers']} />
        </>
      )
    }
    return (
      <>
        <SupervisorMobileHome stats={stats} />
        {/* Renders nothing; keeps the stat counts loading exactly as on desktop. */}
        <SupervisorTable onStatusCountsChange={setStatusCounts} sections={[]} />
      </>
    )
  }

  return (
    <>
      <div className="page-header compact">
        <div className="page-header-title-wrap">
          <div className="supervisor-profile-upload">
            {profileImage ? <img src={profileImage} alt="Supervisor profile" /> : <Icon name="user" />}
          </div>
          <div className="page-header-copy">
            <span className="page-header-kicker">Executive oversight</span>
            <h1>PayFe Supervisor</h1>
            <p>Review applications, audits and customer data.</p>
          </div>
        </div>
        <div className="supervisor-banner-art" aria-hidden="true">
          <img src={welcomeBannerArt} alt="" />
        </div>
      </div>
      <div className="summary-grid five-up supervisor-stats">
        {stats.map((card) => (
          <StatCard key={card.title} title={card.title} value={card.value} note={card.note} tone={card.tone} />
        ))}
      </div>
      <SupervisorTable onStatusCountsChange={setStatusCounts} />
    </>
  )
}

export function SupervisorPage() {
  return (
    <AppLayout route="supervisor">
      <SupervisorDashboard />
    </AppLayout>
  )
}

function SupervisorSectionPage({ title, sections }) {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><h1>{title}</h1></div>
      <SupervisorTable sections={sections} />
    </AppLayout>
  )
}

export function SupervisorApprovalsPage() {
  return <SupervisorSectionPage title="Pending Approvals" sections={['approvals']} />
}

export function SupervisorCustomersPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><h1>Customers</h1></div>
      <SupervisorCustomerDirectory />
    </AppLayout>
  )
}

export function SupervisorUploadsPage() {
  return <SupervisorSectionPage title="Uploads" sections={['uploads']} />
}

export function SupervisorReportsPage() {
  return <SupervisorSectionPage title="Reports" sections={['reports', 'workflow']} />
}

export function SupervisorComingSoonPage({ title }) {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><h1>{title}</h1></div>
      <section className="supervisor-coming-soon card-light">
        <Icon name="spark" />
        <h3>Coming soon</h3>
        <p>{title} is not available yet. Check back after the next update.</p>
      </section>
    </AppLayout>
  )
}
