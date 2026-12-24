import { useEffect, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { TIERS, formatDeposits, shortDate } from '../../cashback'
import { depositPointsText, draftProblem, formatPoints, fromDraft, pointsWorth, toDraft } from '../../depositPoints'
import { TierBadge } from './Icon'
import '../pages/GameCredit.css'
import '../pages/Referrals.css'
import '../pages/Cashback.css'

// On the player's Daily Missions page: the points a big deposit gives them.
export function PlayerDepositPoints({ data }) {
  const { tier, perDollar, minDeposit, recent } = data
  return (
    <section className="ref-page deposit-points">
      <div className="ref-card">
        <h2>Deposit {formatDeposits(minDeposit)} or more, get extra points</h2>
        <p className="deposit-points-now">{depositPointsText(data)}</p>
        <ul className="cb-rates">
          {TIERS.map((name) => (
            <li key={name} className={name === tier ? 'is-mine' : ''}>
              <TierBadge label={name} /><b>{formatPoints(Math.round(perDollar[name] * minDeposit))}</b><small>points for {formatDeposits(minDeposit)}</small>
            </li>
          ))}
        </ul>
        <p className="gc-muted gc-small">It must be one deposit of {formatDeposits(minDeposit)} or more. These points come on top of your missions below.</p>
        {recent.length > 0 && (
          <ul className="ref-list">
            {recent.map((row, index) => (
              <li key={index}><div><b>{formatDeposits(row.deposit)} deposit</b><small>{shortDate(row.day, recent[0].day)}</small></div><b className="deposit-points-plus">+{formatPoints(row.points)} points</b></li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

// On the staff Daily Missions page: supervisors set it, other staff see it.
export function DepositPointsSettings({ readOnly }) {
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const request = async (options = {}) => {
    const response = await fetch(config.REST_API.Supervisor.DepositPoints, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem(readOnly ? 'p4p_basic_token' : 'p4p_supervisor_token')}` },
    })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
    setSaved(data)
    setDraft(toDraft(data.settings))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { request().catch((problem) => setError(problem.message)) }, [readOnly])

  if (!draft) return error ? <p className="mission-api-message" role="alert">{error}</p> : null
  const { settings, pointsPerDollar } = saved
  const problem = draftProblem(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(settings))
  const minimum = Number(draft.minDeposit) || 0
  const change = (changes) => { setStatus(''); setError(''); setDraft({ ...draft, ...changes }) }

  const save = async (event) => {
    event.preventDefault()
    if (problem || !dirty) return
    setSaving(true)
    setError('')
    try {
      await request({ method: 'PUT', body: JSON.stringify(fromDraft(draft)) })
      setStatus(draft.enabled ? 'Saved. It counts for deposits from now on.' : 'Saved. Big deposits give no extra points now. Points already earned are kept.')
      notifyAuditLogUpdated()
    } catch (problem_) {
      setError(problem_.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="ref-page deposit-points" onSubmit={save} noValidate>
      <div className="ref-card">
        <h2>Extra points on big deposits</h2>
        <p className="gc-muted gc-small">One deposit of this size or more gives points for every dollar, by the player&apos;s tier. Smaller deposits only count for the missions below.</p>
        <fieldset disabled={readOnly || saving}>
          <label className="gc-toggle">
            <input type="checkbox" checked={draft.enabled} onChange={(event) => change({ enabled: event.target.checked })} />
            <span aria-hidden="true" />
            <em>{draft.enabled ? 'On' : 'Off'}</em>
          </label>
          <div className="cb-setting">
            <label htmlFor="deposit-points-min"><b>Smallest deposit</b><small>What the player sends, before PayFe fees.</small></label>
            <span className="gc-money"><span>$</span><input id="deposit-points-min" inputMode="numeric" value={draft.minDeposit} onChange={(event) => change({ minDeposit: event.target.value.replace(/\D/g, '').slice(0, 6) })} /></span>
          </div>
          <h3 className="cb-settings-title">Points for every $1</h3>
          <ul className="cb-rates">
            {TIERS.map((tier) => (
              <li key={tier}>
                <TierBadge label={tier} />
                <span className="cb-rate-input"><input aria-label={`${tier} points for every dollar`} inputMode="decimal" value={draft.perDollar[tier]} onChange={(event) => change({ perDollar: { ...draft.perDollar, [tier]: event.target.value.replace(/[^\d.]/g, '').slice(0, 7) } })} /></span>
                <small>{formatDeposits(minimum)} = {pointsWorth(Math.round((Number(draft.perDollar[tier]) || 0) * minimum), pointsPerDollar)}</small>
              </li>
            ))}
          </ul>
        </fieldset>
        <p className="gc-muted gc-small">Now {formatPoints(pointsPerDollar)} points = $1, set in Game Credit. During Diamond Welcome Month everyone gets the Diamond points.</p>
        {(problem || error) && <p className="gc-error" role="alert">{problem || error}</p>}
        {status && <div className="status-banner success" role="status">{status}</div>}
        {!readOnly && (
          <div className="ref-save">
            <span className="gc-muted gc-small">{settings.updatedBy ? `Last changed by ${settings.updatedBy}` : ''}</span>
            <button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        )}
      </div>
    </form>
  )
}
