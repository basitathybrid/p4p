import { useState } from 'react'
import { notifyAuditLogUpdated } from '../../auditEvents'
import config from '../../config'
import { loadExcel } from '../../loadExcel'
import { requestJson } from '../pages/GameCredit'
import { TilePicture } from './PageTitle'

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

// The Excel file with everyone's details, for supervisors only. `panel`: a box of its own, on Home.
export function ApprovedMembersFile({ panel = false, loading = false, count = null }) {
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState({ type: '', message: '' })
  const download = async () => {
    setExporting(true)
    setNotice({ type: '', message: '' })
    try {
      const { applications = [] } = await requestJson(`${config.REST_API.Review.Applications}?status=approved&export=xlsx`, 'supervisor')
      if (!applications.length) {
        setNotice({ type: 'error', message: 'There are no approved members to download.' })
        return
      }
      const XLSX = await loadExcel()
      XLSX.writeFile(buildApprovedCustomersWorkbook(XLSX, applications), `approved-members-${new Date().toISOString().slice(0, 10)}.xlsx`)
      setNotice({ type: 'success', message: `Downloaded ${applications.length} approved member${applications.length === 1 ? '' : 's'}.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setNotice({ type: 'error', message: error.message || 'Unable to download the approved members.' })
    } finally {
      setExporting(false)
    }
  }
  const button = (
    <button type="button" className={panel ? 'approved-members-button' : 'gc-secondary'} onClick={download} disabled={exporting || loading || count === 0}>
      {exporting ? 'Preparing file…' : 'Download Excel file'}
    </button>
  )
  const result = notice.message && <div className={`status-banner ${notice.type}`} role="status">{notice.message}</div>
  if (!panel) return <div className="ma-file"><p>An Excel file of all your approved members, with their contact details and IDs.</p>{button}{result}</div>
  return (
    <section className="supervisor-reports-panel approved-members-export card-light">
      <div>
        <h3 className="staff-heading"><TilePicture name="approved" />Approved Members List</h3>
        <p className="supervisor-reports-copy">
          {loading
            ? 'Loading…'
            : count === 0
              ? 'No approved members yet.'
              : `An Excel file of ${count === 1 ? 'your 1 approved member' : `all ${count} approved members`}, with their contact details, player IDs and approval date.`}
        </p>
      </div>
      {button}
      {result}
    </section>
  )
}
