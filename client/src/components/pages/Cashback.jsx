import { tokenRole } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { TIERS, cashbackNote, dayName, depositStatus, draftProblem, formatCashback, formatDeposits, fromDraft, isRunning, rateText, shortDate, toDraft } from '../../cashback'
import { recallCustomerData, rememberCustomerData } from '../../customerCache'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { TierBadge } from '../ui/Icon'
import { CopyButton } from '../ui/CopyButton'
import { SettingSuggestions } from '../ui/SettingSuggestions'
import './GameCredit.css'
import './Referrals.css'
import './Cashback.css'
import { PageTitle, StaffTitle } from '../ui/PageTitle'
import { TierPicture } from '../ui/TierPicture'
import { useRefreshes } from '../../live'
import { MasterOnly } from '../ui/MasterOnly'
import { MemberCard } from '../ui/MemberCard'
import { useProfilePicture } from '../../useProfilePicture'
import { customerUsage } from '../../customerUsage'

const API = config.REST_API.Cashback

async function requestJson(url, role, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${localStorage.getItem(`p4p_${tokenRole(role)}_token`)}`,
    },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const shortDay = (value) => new Date(value).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })

// ===================== Player =====================

export function useMyCashback(enabled = true) {
  const [data, setData] = useState(() => (enabled ? recallCustomerData('cashback') : null))
  const [error, setError] = useState('')
  const refreshes = useRefreshes()
  useEffect(() => {
    if (!enabled) return undefined
    let active = true
    requestJson(API.Me, 'customer')
      .then((result) => { rememberCustomerData('cashback', result); if (active) { setData(result); setError('') } })
      .catch((problem) => { if (active) setError(problem.message) })
    return () => { active = false }
  }, [enabled, refreshes])
  return { data: enabled ? data : null, error }
}

function PlayerCashback() {
  const { data, error } = useMyCashback()
  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <GlobalLoader message="Loading..." />
  const { current, deposits } = data

  return (
    <div className="ref-page">
      <section className="ref-hero cb-hero">
        {current ? (
          <div>
            <h2>{formatCashback(current.amount)}{current.since ? ` since ${dayName(current.since)}` : ' cashback so far'}</h2>
            <p>{cashbackNote(current)}</p>
            <p className="cb-waiting">It goes straight into your points.</p>
          </div>
        ) : <div><h2>Cashback is not running right now</h2><p>What you earned stays in your points.</p></div>}
      </section>
      {data.takenBack > 0 && <p className="ref-card cb-taken">A deposit was refunded after its cashback was loaded. {formatCashback(data.takenBack)} will come off your next cashback.</p>}

      <div className="cb-columns">
        <div className="cb-column">
          <section className="ref-card">
            <h2>Your cashback</h2>
            {deposits.length === 0 ? <p className="gc-muted">Each deposit and its cashback show here.</p> : (
              <ul className="ref-list">
                {deposits.map((row, index) => (
                  <li key={index}>
                    <div><b>{formatDeposits(row.deposit)} deposit</b><small>{shortDate(row.day, deposits[0].day)} · {rateText(row)}</small></div>
                    <div className="cb-row-right"><b>{formatCashback(row.cashback)}</b><small className="is-completed">{depositStatus(row, data.pointsPerDollar)}</small></div>
                  </li>
                ))}
              </ul>
            )}
            <p className="gc-muted gc-small">Deposits count at the full amount you send, before PayFe&apos;s fee.</p>
          </section>
        </div>
        <div className="cb-column">
          {current && (
            <section className="ref-card">
              <h2>What each tier earns</h2>
              <ul className="cb-rates">
                {current.steps.map((step, index) => (
                  <li key={step.tier} className={step.tier === current.tier && current.counting ? 'is-mine' : ''}><TierPicture tier={step.tier} /><span>{step.tier}</span><b>{step.rate}%</b><small>{index === 0 ? 'From your first $1' : `From ${formatDeposits(step.minimum)}`}</small></li>
                ))}
              </ul>
              <p className="gc-muted gc-small">{current.welcomeUntil ? `Welcome Month: every deposit earns ${current.rateNow}% until ${dayName(current.welcomeUntil)}. After that your rate follows the tier your deposits earned.` : current.endsOn && current.tier !== 'Bronze' ? `You keep ${current.tier} until ${dayName(current.endsOn)}. What you deposit until then decides the days after that.` : current.endsOn ? `Your deposits add up until ${dayName(current.endsOn)}.` : `Your ${current.days} days start with a deposit.`}{' '}When a deposit takes you into a higher tier, the part above that line earns the higher rate.</p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

// The player's card, moved here from Home. What Home loaded last shows at once.
function MyCard() {
  const [account, setAccount] = useState(() => recallCustomerData('session'))
  const refreshes = useRefreshes()
  useEffect(() => {
    let open = true
    requestJson(config.REST_API.Customer.Session, 'customer').then((data) => { rememberCustomerData('session', data); if (open) setAccount(data) }).catch(() => {})
    return () => { open = false }
  }, [refreshes])
  const phone = account?.application?.phone || 'demo'
  const { profileImage } = useProfilePicture('customer', `p4p_customer_profile_image_${phone}`)
  if (account?.status !== 'approved') return null
  const { application, summary, pointsBalance } = account
  const usage = customerUsage(account)
  return <MemberCard application={application} usage={usage} profileImage={profileImage} pointsBalance={pointsBalance} pointsPerDollar={summary?.pointsPerDollar} claim={summary?.claim} />
}

export function CustomerCashbackPage() {
  return (
    <AppLayout route="customer">
      <PageTitle picture="cashback" title="Cashback" />
      <div className="cb-my-card"><MyCard /></div>
      <PlayerCashback />
    </AppLayout>
  )
}

// ===================== Supervisor =====================

// Who it is, and the two IDs staff look players up by.
function PlayerCells({ row }) {
  return (
    <>
      <td data-label="Player"><b>{row.name}</b><small>{row.phone}</small></td>
      <td data-label="Mobile ID">{row.mobileId ? <span className="gc-id"><span className="gc-copyable">{row.mobileId}</span><CopyButton text={row.mobileId} /></span> : '—'}</td>
      <td data-label="Player ID">{row.playerId || '—'}</td>
    </>
  )
}

function Earned({ data }) {
  const { earners, settings, earnsFrom, today } = data
  return (
    <>
      <p className="gc-muted cb-lead">Cashback goes into the player&apos;s points by itself. There is nothing to load: players claim their points like all others.</p>
      <dl className="cb-totals">
        <div className="is-due"><dt>Earned so far</dt><dd>{formatCashback(data.earned)}</dd></div>
        <div><dt>Players</dt><dd>{data.players}</dd></div>
      </dl>
      {earners.length === 0 ? (
        <p className="gc-muted">{!settings.enabled ? 'Cashback is off. Switch it on under Settings.' : earnsFrom > today ? `Cashback starts on ${dayName(earnsFrom)}.` : 'Players who earn cashback show here.'}</p>
      ) : (
        <table className="data-table gc-table cb-payouts">
          <thead><tr><th>Player</th><th>Mobile ID</th><th>Player ID</th><th>Deposits</th><th>Last deposit</th><th>Cashback</th></tr></thead>
          <tbody>
            {earners.map((row) => (
              <tr key={row.phone}>
                <PlayerCells row={row} />
                <td data-label="Deposits">{formatDeposits(row.deposited)}<small>{row.deposits === 1 ? '1 deposit' : `${row.deposits} deposits`}</small></td>
                <td data-label="Last deposit">{shortDate(row.lastDay, today)}</td>
                <td data-label="Cashback"><b className="cb-amount">{formatCashback(row.earned)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.players > earners.length && <p className="gc-muted gc-small">The {earners.length} players with the newest deposits.</p>}
    </>
  )
}

function Loaded({ data }) {
  return (
    <>
      <p className="gc-muted cb-lead">Cashback that staff loaded into games by hand, before it went into points. It did not become points too.</p>
      <table className="data-table gc-table cb-payouts">
        <thead><tr><th>Player</th><th>Mobile ID</th><th>Player ID</th><th>Loaded into</th><th>Cashback</th><th>Loaded</th></tr></thead>
        <tbody>
          {data.loaded.map((row) => (
            <tr key={row.id}>
              <PlayerCells row={row} />
              <td data-label="Loaded into">{row.game ? <>{row.game}<small>{row.gameUsername}</small></> : '—'}</td>
              <td data-label="Cashback"><b className="cb-amount">{formatCashback(row.amount)}</b></td>
              <td data-label="Loaded">{shortDay(row.paidAt)}<small>by {row.paidBy}</small></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

function CashbackSettings({ data, onSaved }) {
  const { settings, today } = data
  const saved = toDraft(settings, data.today)
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const running = isRunning(settings, today)
  const problem = draftProblem(draft, { today, running })
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const change = (changes) => { setStatus(''); setError(''); setDraft((current) => ({ ...current, ...changes })) }

  const save = async (event) => {
    event.preventDefault()
    if (problem || !dirty) return
    setSaving(true)
    setError('')
    try {
      await requestJson(API.Settings, 'supervisor', { method: 'PUT', body: JSON.stringify(fromDraft(draft)) })
      notifyAuditLogUpdated()
      setStatus(draft.enabled ? 'Saved. New deposits use these settings.' : 'Saved. Cashback is off. What players already earned stays in their points.')
      const next = await onSaved()
      if (next) setDraft(toDraft(next.settings, next.today))
    } catch (problem_) {
      setError(problem_.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="ref-settings" onSubmit={save} noValidate>
      <label className="gc-toggle">
        <input type="checkbox" checked={draft.enabled} onChange={(event) => change({ enabled: event.target.checked })} />
        <span aria-hidden="true" />
        <em>{draft.enabled ? 'On: players earn cashback' : 'Off: players do not earn cashback'}</em>
      </label>
      <SettingSuggestions kind="cashback" draft={draft} onChoose={change} />
      <h2 className="ref-title cb-settings-title">Cashback rates</h2>
      <ul className="cb-rates">
        {TIERS.map((tier) => (
          <li key={tier}>
            <TierBadge label={tier} />
            <span className="cb-rate-input"><input aria-label={`${tier} cashback rate in percent`} inputMode="decimal" value={draft.rates[tier]} onChange={(event) => change({ rates: { ...draft.rates, [tier]: event.target.value.replace(/[^\d.]/g, '').slice(0, 5) } })} />%</span>
            <small>From {formatDeposits(data.minimums[tier])}</small>
          </li>
        ))}
      </ul>
      <p className="gc-muted gc-small">Every deposit earns the rate of the player&apos;s tier, which they keep for {data.periodDays} days from the day they reach it. When a deposit takes them into a higher tier, the part above that line earns the higher rate. While a free tier is on, every deposit earns at least the rate of that tier. The tier amounts are set in Tier Configuration. A change here only counts for new deposits.</p>
      <div className="cb-setting">
        <label htmlFor="cb-limit"><b>Limit per player</b><small>The most one player can earn in their {data.periodDays} days. Leave empty for no limit.</small></label>
        <span className="gc-money"><span>$</span><input id="cb-limit" inputMode="numeric" placeholder="No limit" value={draft.monthlyLimit} onChange={(event) => change({ monthlyLimit: event.target.value.replace(/\D/g, '').slice(0, 7) })} /></span>
      </div>
      {draft.enabled && (
        <div className="cb-setting">
          <label htmlFor="cb-start"><b>{running ? 'Running since' : 'Cashback starts'}</b><small>{running ? 'Deposits from this day on count.' : data.welcome ? `${data.welcome.tier} is free now. Every deposit in a player's free days earns at least the ${data.welcome.tier} rate.` : 'Deposits from this day on count.'}</small></label>
          {running ? <b>{dayName(settings.startDate)}</b> : <input id="cb-start" type="date" min={today} value={draft.startDate} onChange={(event) => change({ startDate: event.target.value })} />}
        </div>
      )}
      {(problem || error) && <p className="gc-error" role="alert">{problem || error}</p>}
      {status && <div className="status-banner success" role="status">{status}</div>}
      <div className="ref-save">
        <span className="gc-muted gc-small">{settings.updatedBy ? `Last changed by ${settings.updatedBy}` : ''}</span>
        <button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  )
}

function SupervisorCashback() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(() => requestJson(API.Manage, 'supervisor')
    .then((result) => { setData(result); return result })
    .catch((problem) => { setError(problem.message); return null }), [])
  useEffect(() => { load() }, [load])
  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  const tabs = [['earned', 'Earned'], ...(data.loaded.length ? [['loaded', 'Completed']] : []), ['settings', 'Settings']]
  // An old link to a tab that is gone opens the first one.
  const tab = tabs.find(([value]) => value === searchParams.get('tab'))?.[0] || 'earned'

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor">
      <div className="gc-tabs cb-tabs" role="tablist">
        {tabs.map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-on' : ''} onClick={() => setSearchParams({ tab: value })}>{label}</button>
        ))}
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {tab === 'settings' && <MasterOnly><CashbackSettings data={data} onSaved={load} /></MasterOnly>}
      {tab === 'earned' && <Earned data={data} />}
      {tab === 'loaded' && <Loaded data={data} />}
    </section>
  )
}

export function SupervisorCashbackPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="cashback">Cashback</StaffTitle></div>
      <p className="gc-intro">Players get part of every deposit back, at the rate of their tier. It goes straight into their points.</p>
      <SupervisorCashback />
    </AppLayout>
  )
}
