import { staffToken } from '../../staffRole'
import { useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'

const MIN_DAYS = 7
const MAX_DAYS = 365

// How many days a player keeps a tier, and how long their deposits add up. The server keeps
// the period every player is in, so a change never moves an end date a player was shown.
export function TierPeriodForm({ days, onSaved }) {
  const [draft, setDraft] = useState(String(days))
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState({ type: '', message: '' })
  const value = Number(draft)
  const valid = draft !== '' && value >= MIN_DAYS && value <= MAX_DAYS
  const changed = value !== days

  const save = async (event) => {
    event.preventDefault()
    if (!valid || !changed) return
    setSaving(true)
    setStatus({ type: '', message: '' })
    try {
      const response = await fetch(config.REST_API.Tiers.Period, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${staffToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: value }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to save the number of days.')
      onSaved(data.periodDays)
      setStatus({ type: 'success', message: `Saved. New tier periods last ${data.periodDays} days.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Unable to save the number of days.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="tier-period" onSubmit={save} noValidate>
      <label htmlFor="tier-period-days">
        <b>How long a tier lasts</b>
        <small>A player keeps a tier for this many days from the day they reach it. What they deposit in those days decides the next ones. Cashback follows the same days.</small>
      </label>
      <div className="tier-period-controls">
        <input
          id="tier-period-days"
          inputMode="numeric"
          autoComplete="off"
          value={draft}
          onChange={(event) => { setDraft(event.target.value.replace(/\D/g, '').slice(0, 3)); setStatus({ type: '', message: '' }) }}
        />
        <span>days</span>
        <button type="submit" className="edit-btn" disabled={saving || !valid || !changed}>{saving ? 'Saving...' : 'Save days'}</button>
      </div>
      {!valid && <p className="tier-period-note is-error" role="alert">Enter a number from {MIN_DAYS} to {MAX_DAYS}.</p>}
      {valid && changed && <p className="tier-period-note">Players who are already in their {days} days finish them first. Their next period lasts {value} days.</p>}
      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}
    </form>
  )
}
