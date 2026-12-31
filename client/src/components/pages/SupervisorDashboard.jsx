import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import roles from '../../data/roles'
import config from '../../config'
import { taskDone } from '../../taskDone'
import { initials } from '../../initials'
import { useProfilePicture } from '../../useProfilePicture'
import welcomeBannerArt from '../../assets/play4perks-banner-art.png'
import { AppLayout, useIsCompactLayout } from '../layout/AppLayout'
import { Icon, StatCard, StatusBadge } from '../ui/Icon'
import { SupervisorCustomerDirectory } from '../ui/SupervisorCustomerDirectory'
import { UploadHistory } from '../ui/UploadHistory'
import { uploadProblem } from '../../uploadFiles'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { useRoomFeatures } from '../../roomFeatures'
import { SupervisorAuditLog } from '../ui/SupervisorAuditLog'
import { ReviewButton, ReviewField, ReviewNote, ReviewPlayer, ReviewTop } from '../ui/ReviewSheet'
import { StaffPushLine } from '../ui/StaffPush'
import { PhoneChangeRequests } from '../ui/PhoneChangeRequests'
import { SupervisorMobileHome } from '../ui/SupervisorMobileHome'
import { RoomLinkBox } from '../ui/RoomLinkBox'
import { FeedHomeSection } from '../feed/CustomerFeed'
import { mayUse, useStaffAccess } from '../../staffAccess'
import { useStaffRemembered } from '../../staffMemory'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { SupervisorTierManagement } from './SupervisorRecords'
import { PICTURES, StaffTitle, TilePicture } from '../ui/PageTitle'

// Members Approval is the same page for a supervisor and for a basic user who may approve.
const reviewApi = (role) => {
  const list = role === 'basic' ? config.REST_API.Basic.Approvals : config.REST_API.Review.Applications
  const key = role === 'basic' ? 'p4p_basic_token' : 'p4p_supervisor_token'
  return {
    list,
    one: (phone) => `${list}/${phone}`,
    decision: (phone) => `${list}/${phone}/decision`,
    headers: () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem(key) || ''}` }),
  }
}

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

// The Excel code is big, so it is fetched only when staff use a file, not by every player.
const loadExcel = () => import('xlsx').catch(() => { throw new Error('The Excel part of the app could not be loaded. Refresh the page and try again.') })

// Excel date cells are written out with their display format, often date-only ("12/5/26"),
// which drops the time. Write every date cell as a full date and time instead.
function excelSheetToCsv(XLSX, sheet) {
  for (const [address, cell] of Object.entries(sheet)) {
    if (address.startsWith('!') || cell?.t !== 'n' || !cell.z || !XLSX.SSF.is_date(cell.z)) continue
    cell.w = XLSX.SSF.format('yyyy-mm-dd hh:mm:ss', cell.v)
  }
  return XLSX.utils.sheet_to_csv(sheet)
}

function formatPhone(phone) {
  if (!phone) return ''
  if (phone.startsWith('+')) return phone
  const digits = phone.replace(/\D/g, '')
  return digits.length === 10 ? `+1${digits}` : `+${digits}`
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

function buildApprovedCustomersWorkbook(XLSX, rows) {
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
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Approved Members')
  return workbook
}

// P3M Manual Upload is not on the dashboard or in a menu (deposits come from PayFe). Its page still
// works at /supervisor/uploads, in case a file has to be uploaded by hand.
const DASHBOARD_SECTIONS = ['approvals', 'workflow', 'customers', 'audit', 'tiers']
const MAIN_SECTIONS = ['approvals', 'workflow', 'customers', 'audit']
const SIDE_SECTIONS = ['uploads', 'tiers']

function SupervisorTable({ role = 'supervisor', onStatusCountsChange = () => {}, approvalsOnly = false, sections = approvalsOnly ? ['approvals'] : DASHBOARD_SECTIONS }) {
  const location = useLocation()
  const navigate = useNavigate()
  const access = useStaffAccess()
  const api = reviewApi(role)
  const compact = useIsCompactLayout()
  const loadedRef = useRef(false)
  // On phones and tablets an application opens as a screen of its own. It is a step in the browser's
  // history, so swiping back returns to the list.
  const linkedPhone = new URLSearchParams(location.search).get('application')
  const openedPhone = approvalsOnly && compact ? location.state?.opened || linkedPhone || '' : ''
  const show = (section) => sections.includes(section)
  const showMain = MAIN_SECTIONS.some(show)
  const showSide = SIDE_SECTIONS.some(show)
  const fullDashboard = !approvalsOnly && sections === DASHBOARD_SECTIONS
  const [applications, setApplications] = useState([])
  const [selectedPhone, setSelectedPhone] = useState('')
  const [form, setForm] = useState(emptyDetails)
  const [status, setStatus] = useState({ type: 'idle', message: '' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportStatus, setExportStatus] = useState({ type: 'idle', message: '' })
  const [uploading, setUploading] = useState(false)
  const [draggingFile, setDraggingFile] = useState(false)
  const [showUploadHistory, setShowUploadHistory] = useState(false)
  const [uploadVersion, setUploadVersion] = useState(0)
  const [uploadStats, setUploadStats] = useState(roles.supervisor.upload)
  const [uploadStatus, setUploadStatus] = useState({ type: 'idle', message: '', details: [] })
  const [statusCounts, setStatusCounts] = useState({ submitted: 0, pendingReview: 0, decided: 0, active: 0 })

  const selectedApplication = useMemo(
    () => applications.find((item) => item.phone === selectedPhone) || null,
    [applications, selectedPhone],
  )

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
      const response = await fetch(api.list, {
        headers: api.headers(),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to load applications.')
      }

      const allApplications = data.applications || []
      const pendingApplications = allApplications.filter((item) => item.status === 'pending_review')

      setApplications(pendingApplications)
      const nextStatusCounts = {
        submitted: allApplications.length,
        pendingReview: pendingApplications.length,
        decided: allApplications.filter((item) => item.status === 'approved' || item.status === 'rejected').length,
        active: allApplications.filter((item) => item.status === 'approved' && !item.disabled).length,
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
    // Opening an application, or going back to the list after a decision, needs no new list.
    if (loadedRef.current && (location.state?.opened || location.state?.decided)) return
    loadedRef.current = true
    loadApplications(location.state?.opened || linkedPhone)
    if (location.hash === '#pending-applications') {
      document.getElementById(location.hash.slice(1))?.scrollIntoView()
    }
  }, [location.search, location.hash, location.key])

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
    if (approvalsOnly && compact) {
      setStatus({ type: 'idle', message: '' })
      navigate(location.pathname, { state: { opened: phone } })
      window.scrollTo(0, 0)
    }
    try {
      const response = await fetch(api.one(phone), {
        headers: api.headers(),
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
    const response = await fetch(api.one(phone), {
      method: 'PATCH',
      headers: api.headers(),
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

      const response = await fetch(api.decision(selectedApplication.phone), {
        method: 'POST',
        headers: api.headers(),
        body: JSON.stringify({
          decision,
          reviewer: roles.supervisor.user.name,
        }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || `Unable to mark application ${decision}.`)
      }

      taskDone(role, 'POST')
      await loadApplications()
      if (openedPhone) {
        navigate(location.pathname, { replace: true, state: { decided: true } })
        window.scrollTo(0, 0)
      }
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
    setExportStatus({ type: 'idle', message: '' })

    try {
      const response = await fetch(`${config.REST_API.Review.Applications}?status=approved&export=xlsx`, {
        headers: SUPERVISOR_HEADERS(),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to download the approved members.')
      }

      const approvedApplications = data.applications || []

      if (approvedApplications.length === 0) {
        setExportStatus({ type: 'error', message: 'There are no approved members to download.' })
        return
      }

      const timestamp = new Date().toISOString().slice(0, 10)
      const XLSX = await loadExcel()
      const workbook = buildApprovedCustomersWorkbook(XLSX, approvedApplications)
      XLSX.writeFile(workbook, `approved-members-${timestamp}.xlsx`)
      setExportStatus({ type: 'success', message: `Downloaded ${approvedApplications.length} approved member${approvedApplications.length === 1 ? '' : 's'}.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setExportStatus({ type: 'error', message: error.message || 'Unable to download the approved members.' })
    } finally {
      setExporting(false)
    }
  }

  const handleTransactionUpload = (event) => {
    const files = [...(event.target.files || [])]
    event.target.value = ''
    if (files.length) uploadTransactions(files)
  }

  const handleUploadDrag = (event) => {
    // Without this the browser would open the dropped file instead of handing it to the page.
    event.preventDefault()
    setDraggingFile(event.type === 'dragover' && !uploading)
  }

  const handleUploadDrop = (event) => {
    handleUploadDrag(event)
    if (!uploading) uploadTransactions([...event.dataTransfer.files])
  }

  const uploadTransactions = async (files) => {
    const problem = uploadProblem(files)
    if (problem) {
      setUploadStatus({ type: 'error', message: problem, details: [] })
      return
    }
    const file = files[0]

    setUploading(true)
    setUploadStatus({ type: 'idle', message: '', details: [] })

    try {
      const isExcel = /\.(xlsx|xls)$/i.test(file.name)
      const XLSX = isExcel ? await loadExcel() : null
      const workbook = isExcel ? XLSX.read(await file.arrayBuffer(), { type: 'array', cellNF: true }) : null
      const csv = isExcel
        ? excelSheetToCsv(XLSX, workbook.Sheets[workbook.SheetNames[0]])
        : await file.text()
      const response = await fetch(config.REST_API.Uploads.Transactions, {
        method: 'POST',
        headers: { ...SUPERVISOR_HEADERS(), 'Content-Type': 'text/csv', 'X-File-Name': encodeURIComponent(file.name) },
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
        details: [
          `${data.totals.duplicates} duplicate(s) skipped, ${data.totals.unmatched} unmatched, ${data.totals.invalid} invalid.`,
          ...(data.totals.beforeSignup
            ? [`${data.totals.beforeSignup} left out because they were made before the player signed up.`]
            : []),
          ...(data.totals.noLoginPlayers
            ? [`${data.totals.noLoginPlayers} ${data.totals.noLoginPlayers === 1 ? 'player has' : 'players have'} no app login yet, so they got no mission points for these transactions.`]
            : []),
          ...(data.totals.fromPayfe
            ? [`${data.totals.fromPayfe} left out because PayFe now provides transactions from that date.`]
            : []),
        ],
      })
      notifyAuditLogUpdated()
      setUploadVersion((current) => current + 1)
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

  const approvedCount = statusCounts.active
  // The Excel file with everyone's details stays with the supervisors.
  const approvedMembersList = role === 'supervisor' && (
    <section className="supervisor-reports-panel approved-members-export card-light">
      <div>
        <h3 className="staff-heading"><TilePicture name="approved" />Approved Members List</h3>
        <p className="supervisor-reports-copy">
          {loading
            ? 'Loading…'
            : approvedCount === 0
              ? 'No approved members yet.'
              : `An Excel file of ${approvedCount === 1 ? 'your 1 approved member' : `all ${approvedCount} approved members`}, with their contact details, player IDs and approval date.`}
        </p>
      </div>
      <button type="button" className="approved-members-button" onClick={handleExportApproved} disabled={exporting || loading || approvedCount === 0}>
        {exporting ? 'Preparing file…' : 'Download Excel file'}
      </button>
      {exportStatus.message && (
        <div className={`status-banner ${exportStatus.type}`} role="status">{exportStatus.message}</div>
      )}
    </section>
  )

  const field = (name, extra) => ({ name, value: form[name], onChange: handleChange, disabled: saving, ...extra })
  const details = selectedApplication && (
    <div className="rv">
      <div className="rv-body">
        <ReviewPlayer name={form.name} phone={form.phone} status={selectedApplication.status} />
        <ReviewField icon="user" label="Name" input={field('name')} />
        <ReviewField icon="phone" label="Phone Number" value={form.phone} />
        <ReviewField icon="mail" label="Email Address" input={field('email', { type: 'email' })} />
        <ReviewField icon="card" label="Player Mobile ID" input={field('playerMobileId')} />
        <ReviewField icon="hash" label="Player ID" wide input={field('playerId', { inputMode: 'numeric', maxLength: 19, className: 'is-key' })} error={playerIdError} />
        <div className="rv-pair">
          <ReviewField icon="layers" label="Status" value={form.status} />
          <ReviewField icon="shield" label="Verify Account" value={selectedApplication.detailsSentAt ? `Sent ${new Date(selectedApplication.detailsSentAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'Not sent yet'} />
        </div>
        <details className="rv-more" key={selectedApplication.phone}>
          <summary><Icon name="link" /> Facebook, Instagram, Telegram <Icon name="chevron-down" /></summary>
          <div className="rv-more-body">
            <ReviewField icon="facebook" label="Facebook Link" input={field('facebook')} />
            <ReviewField icon="instagram" label="Instagram Handle" input={field('instagram')} />
            <ReviewField icon="telegram" label="Telegram ID" input={field('telegram')} />
          </div>
        </details>
        {missingRequiredFields && <ReviewNote>Player ID (7-digit number) and Player Mobile ID are required before this application can be approved.</ReviewNote>}
        <div className="rv-buttons">
          <ReviewButton tone="yes" icon="check" onClick={() => handleDecision('approved')} disabled={saving || missingApprovalFields}>Approve</ReviewButton>
          <ReviewButton tone="no" icon="x" onClick={() => handleDecision('rejected')} disabled={saving}>Reject</ReviewButton>
        </div>
      </div>
    </div>
  )

  if (openedPhone && openedPhone === selectedPhone && details) {
    return (
      <div className="rv-screen">
        <ReviewTop
          title="Application Details"
          onBack={() => (location.state?.opened ? navigate(-1) : navigate(location.pathname, { replace: true }))}
          action={(role === 'supervisor' || mayUse(access, 'players')) && <Link className="rv-square" to={role === 'basic' ? '/basic-user/customers' : '/supervisor/customers'} aria-label="Find a player"><Icon name="user-search" /></Link>}
        />
        {status.message && <div className={`status-banner ${status.type}`} role="status">{status.message}</div>}
        {details}
      </div>
    )
  }

  return (
    <>
    <div className={`supervisor-layout${approvalsOnly ? ' supervisor-approvals-layout' : ''}${approvalsOnly && (!selectedApplication || compact) ? ' supervisor-approvals-empty' : ''}${showMain && showSide ? '' : ' supervisor-layout-single'}`}>
      {showMain && (
      <div className="supervisor-main">
        {show('approvals') && (
        <>
        <div className="supervisor-queue card-light" id="pending-applications">
          <div className="section-title-row">
            <h3 className="staff-heading"><TilePicture name="waiting" />Pending Applications</h3>
            <span className="secondary-badge">{applications.length}</span>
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
                <div className="queue-avatar">{initials(item.name)}</div>
                <div className="queue-copy">
                  <div className="queue-name">{item.name}</div>
                  <div className="queue-phone">{formatPhone(item.phone)}</div>
                  <div className="queue-meta">{formatSubmittedAt(item.submittedAt)}</div>
                  <div className={`queue-details${item.detailsSentAt ? ' is-sent' : ''}`}>{item.detailsSentAt ? '✓ Details sent' : 'Details not sent yet'}</div>
                </div>
                <span className="chevron-btn"><Icon name="chevron" /></span>
              </button>
            ))}
          </div>
          {fullDashboard && <button className="ghost-link">View all pending applications</button>}
        </div>

        {details && !(approvalsOnly && compact) && (
        <div className="supervisor-details card-light">
          <h3 className="rv-heading">Application Details</h3>
          {details}
        </div>
        )}
        {approvedMembersList}
        </>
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
        {show('audit') && <SupervisorAuditLog boxed />}
      </div>
      )}

      {showSide && (
      <div className="supervisor-side">
        {show('uploads') && (
        <div className="upload-panel card-light">
          {/* On its own page the page heading already says it. */}
          {sections?.length !== 1 && (
          <div className="upload-header">
            <h3>P3M Manual Upload</h3>
          </div>
          )}
          <div className={`upload-zone ${draggingFile ? 'is-dragging' : ''}`} onDragOver={handleUploadDrag} onDragLeave={handleUploadDrag} onDrop={handleUploadDrop}>
            <TilePicture name="upload" className="upload-picture" />
            <div className="upload-prompt"><span className="upload-prompt-drag">{draggingFile ? 'Drop the file to upload it' : 'Drag and drop a CSV or Excel file here'}</span><span className="upload-prompt-tap">Choose a CSV or Excel file</span></div>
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
          <button type="button" className="ghost-link block-link" aria-expanded={showUploadHistory} aria-controls="upload-history" onClick={() => setShowUploadHistory((current) => !current)}>
            {showUploadHistory ? 'Hide upload history' : 'View upload history'}
          </button>
          {showUploadHistory && <UploadHistory version={uploadVersion} />}
        </div>
        )}
        {show('tiers') && <SupervisorTierManagement />}
      </div>
      )}
    </div>
    </>
  )
}

export function SupervisorDashboard() {
  const location = useLocation()
  const isCompact = useIsCompactLayout()
  const [statusCounts, setStatusCounts] = useStaffRemembered('supervisor', 'counts', { submitted: 0, pendingReview: 0, decided: 0, active: 0 })
  const { profileImage } = useProfilePicture('supervisor')
  const isMaster = useIsMasterSupervisor()
  const { platformOwner } = useRoomFeatures('supervisor')

  const stats = [
    {
      ...roles.supervisor.stats[0],
      value: String(statusCounts.pendingReview),
      note: statusCounts.pendingReview ? 'Requires your review' : 'Queue is clear',
    },
    {
      ...roles.supervisor.stats[1],
      value: String(statusCounts.active),
      note: statusCounts.active ? 'In this game room' : 'No approved players yet',
    },
  ]

  if (isCompact) {
    // Phones and tablets: dashboard sections live on their own pages, reached from the tiles.
    if (location.hash === '#pending-applications') {
      return <Navigate to={{ pathname: '/supervisor/approvals', search: location.search }} replace />
    }
    if (location.hash === '#tier-configuration') {
      return <Navigate to="/supervisor/tiers" replace />
    }
    return (
      <>
        <StaffPushLine />
        <SupervisorMobileHome stats={stats} />
        <RoomLinkBox />
        {/* Renders nothing; keeps the stat counts loading exactly as on desktop. */}
        <SupervisorTable onStatusCountsChange={setStatusCounts} sections={[]} />
      </>
    )
  }

  return (
    <>
      <StaffPushLine />
      <div className="page-header compact">
        <div className="page-header-title-wrap">
          <div className="supervisor-profile-upload">
            {profileImage ? <img src={profileImage} alt="Supervisor profile" /> : <TilePicture name="staff" className="banner-picture" />}
          </div>
          <div className="page-header-copy">
            <div className="supervisor-banner-tags">
              <span className="page-header-kicker">Executive oversight</span>
              {isMaster && <span className="master-badge">{platformOwner ? 'All game rooms' : 'Master account'}</span>}
            </div>
            <h1>{platformOwner ? 'Grandmaster' : 'CK Manager'}</h1>
            <p>Review applications, audits and player details.</p>
          </div>
        </div>
        <div className="supervisor-banner-art" aria-hidden="true">
          <img src={welcomeBannerArt} alt="" />
        </div>
      </div>
      <div className="summary-grid two-up supervisor-stats">
        {stats.map((card) => (
          <Link key={card.title} to={card.to} className="stat-card-link">
            <StatCard title={card.title} value={card.value} note={card.note} tone={card.tone} picture={PICTURES[card.picture]} />
          </Link>
        ))}
      </div>
      <RoomLinkBox />
      <div className="feed-home-desktop"><FeedHomeSection role="supervisor" /></div>
      <SupervisorTable onStatusCountsChange={setStatusCounts} />
    </>
  )
}

export function SupervisorPage() {
  const location = useLocation()
  if (new URLSearchParams(location.search).has('application')) {
    return <Navigate to={{ pathname: '/supervisor/approvals', search: location.search, hash: location.hash }} replace />
  }

  return (
    <AppLayout route="supervisor">
      <SupervisorDashboard />
    </AppLayout>
  )
}

function ApprovalsPage({ role }) {
  const access = useStaffAccess()
  const gives = (area) => role === 'supervisor' || mayUse(access, area)
  return (
    <AppLayout route={role}>
      <div className="page-header compact approvals-page-header rv-hides">
        <div className="page-header-copy">
          <span className="page-header-kicker">Customer onboarding</span>
          <StaffTitle picture="approvals">Members Approval</StaffTitle>
          <p>Review applications, update customer details, and record approval decisions.</p>
        </div>
      </div>
      {gives('phone_changes') && <PhoneChangeRequests alone={!gives('approve_players')} />}
      {gives('approve_players') && <SupervisorTable role={role} approvalsOnly />}
    </AppLayout>
  )
}

export const SupervisorApprovalsPage = () => <ApprovalsPage role="supervisor" />
export const BasicApprovalsPage = () => <ApprovalsPage role="basic" />

function SupervisorSectionPage({ title, sections }) {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="upload">{title}</StaffTitle></div>
      <SupervisorTable sections={sections} />
    </AppLayout>
  )
}

export function SupervisorCustomersPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="players">Player Details</StaffTitle></div>
      <SupervisorCustomerDirectory titled={false} />
    </AppLayout>
  )
}

export function SupervisorUploadsPage() {
  return <SupervisorSectionPage title="P3M Manual Upload" sections={['uploads']} />
}
