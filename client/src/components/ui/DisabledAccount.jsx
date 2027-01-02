import { useState } from 'react'
import config from '../../config'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { notifyAuditLogUpdated, notifyCustomerStatusUpdated } from '../../auditEvents'
import { staffToken } from '../../staffRole'
import { Icon } from './Icon'

const day = (at) => new Date(at).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' })

// In the record of a player whose account is disabled after 30 days without a load. A load opens it by
// itself; a master account can open it by hand, for 30 days.
export function DisabledAccount({ customer, onOpened }) {
  const isMaster = useIsMasterSupervisor()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!customer.disabled) return null

  const open = async () => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(config.REST_API.Supervisor.OpenPlayer(customer.phone), { method: 'POST', headers: { Authorization: `Bearer ${staffToken()}` } })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to open this account.')
      notifyAuditLogUpdated()
      notifyCustomerStatusUpdated()
      onOpened(customer)
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }

  return (
    <section className="bonus-staff is-locked account-disabled" aria-label="Disabled account">
      <div>
        <b><Icon name="lock" /> Disabled since {day(customer.disabledAt)}</b>
        <small>No load in 30 days. The player only has the messenger and can claim points. It opens by itself when they load.{isMaster ? '' : ' Your master account can open it by hand.'}</small>
      </div>
      {isMaster && <button type="button" className="account-open" onClick={open} disabled={busy}>{busy ? 'Opening...' : 'Open for 30 days'}</button>}
      {error && <p className="bonus-error" role="alert">{error}</p>}
    </section>
  )
}
