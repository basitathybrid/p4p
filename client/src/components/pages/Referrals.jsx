import { tokenRole } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { referralLink, regularText, rewardSummary, settingsProblem, shareText, smallPrint, stageText } from '../../referrals'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { useRemembered } from '../../useRemembered'
import { Icon } from '../ui/Icon'
import { BonusNotice } from '../ui/BonusRules'
import { SettingSuggestions } from '../ui/SettingSuggestions'
import './GameCredit.css'
import './Referrals.css'
import { PageTitle, TilePicture, StaffTitle } from '../ui/PageTitle'
import { useRefreshes } from '../../live'
import { MasterOnly } from '../ui/MasterOnly'

const API = config.REST_API.Referrals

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

const formatDate = (value) => (value ? new Date(value).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }) : '—')
const formatMoney = (value) => `$${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`

function Coin({ name }) {
  return <span className="gc-coin" aria-hidden="true"><Icon name={name} /></span>
}

function StagePill({ stage }) {
  return <span className={`gc-pill ref-pill is-${stage.tone}`}>{stage.label}</span>
}

// ===================== Player =====================

function ShareBox({ code, link, rules }) {
  const [copied, setCopied] = useState('')
  const text = shareText(link, rules.friendReward)
  const copy = async (what, value) => {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      // Older browsers: show the text so it can be copied by hand.
      window.prompt('Copy this:', value)
      return
    }
    setCopied(what)
    window.setTimeout(() => setCopied(''), 2000)
  }
  return (
    <section className="ref-card ref-share" aria-label="Your invite">
      <p className="ref-label">Your code</p>
      <button type="button" className="ref-code" onClick={() => copy('code', code)} aria-label={`Copy your code ${code}`}>
        {code}<small aria-live="polite">{copied === 'code' ? 'Copied' : 'Tap to copy'}</small>
      </button>
      <p className="ref-link">{link}</p>
      <div className="ref-share-buttons">
        <button type="button" className="gc-primary" onClick={() => copy('link', link)}>{copied === 'link' ? 'Link copied' : 'Copy link'}</button>
        <a className="gc-secondary" href={`sms:?&body=${encodeURIComponent(text)}`}>Text</a>
        <a className="gc-secondary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
      </div>
    </section>
  )
}

function InviteCard({ invite, rules }) {
  const left = Math.max(0, rules.minDeposit - invite.deposited)
  const text = {
    rewarded: invite.dollars ? `You got ${formatMoney(invite.dollars)} for joining. Enjoy!` : 'Your invite is complete.',
    needs_id: `Verify your ID on the Birthday Rewards page and deposit ${formatMoney(rules.minDeposit)}. Then our team will review your ${formatMoney(rules.friendReward)} reward.`,
    approved: `Deposit ${formatMoney(left)} more and our team will review your ${formatMoney(rules.friendReward)} reward.`,
    review: `You reached ${formatMoney(rules.minDeposit)}. Our team is reviewing your ${formatMoney(rules.friendReward)} reward.`,
  }[invite.stage]
  // Nothing to say when the invite is blocked, finished long ago, or gives the friend nothing.
  if (!text || (!rules.friendReward && invite.stage !== 'rewarded')) return null
  return (
    <section className="ref-card ref-invite">
      <TilePicture name="refer" className="is-row" />
      <div><b>{invite.inviterName} invited you</b><p>{text}</p></div>
    </section>
  )
}

function PlayerReferrals() {
  const [data, setData] = useRemembered('referrals')
  const refreshes = useRefreshes()
  const [error, setError] = useState('')

  useEffect(() => {
    requestJson(API.Me, 'customer').then(setData).catch((problem) => setError(problem.message))
  }, [setData, refreshes])

  if (error && !data) return <div className="status-banner error" role="alert">{error}</div>
  if (!data) return <GlobalLoader message="Loading..." />
  const { rules, friends, invite } = data
  const regular = regularText(data.myDeposits, rules.regularDeposits)

  return (
    <div className="ref-page">
      {rules.enabled ? (
        <>
          <section className="ref-hero">
            <TilePicture name="rewards" className="is-row" />
            <div>
              <h2>{rewardSummary(rules)}</h2>
              <p>Rewards arrive as points you can swap for game credit.</p>
              {regular && <p className={regular.ok ? 'ref-ok' : 'ref-need'}>{regular.text}</p>}
            </div>
          </section>
          <div className="ref-columns">
            <ShareBox code={data.code} link={referralLink(window.location.origin, data.roomCode, data.code)} rules={rules} />
            <section className="ref-card" aria-label="How it works">
              <ol className="ref-steps">
                <li><b>Share your link</b><span>Send it to a friend who is new here.</span></li>
                <li><b>They sign up</b><span>With your code, and verify their phone by text.</span></li>
                {rules.requireId && <li><b>They verify their ID</b><span>On their Birthday Rewards page.</span></li>}
                <li><b>They deposit {formatMoney(rules.minDeposit)}</b><span>In one deposit or a few.</span></li>
                <li><b>We approve, points arrive</b><span>{rules.inviterReward && rules.friendReward ? 'For both of you.' : rules.inviterReward ? 'For you.' : 'For your friend.'}</span></li>
              </ol>
            </section>
          </div>
        </>
      ) : <p className="ref-card">Refer a Friend is not running right now.</p>}

      {rules.enabled && invite && <InviteCard invite={invite} rules={rules} />}

      <section className="ref-card" aria-label="Your friends">
        <div className="ref-head">
          <h2>Your friends</h2>
          <div className="ref-totals">
            <span>Earned <b>{formatMoney(data.earned.dollars)}</b></span>
            <span>This month <b>{data.paidThisMonth} of {rules.monthlyLimit}</b></span>
          </div>
        </div>
        {friends.length === 0 ? <p className="gc-muted">No friends yet. Friends who sign up with your code show here.</p> : (
          <ul className="ref-list">
            {friends.map((friend) => (
              <li key={friend.id}>
                <div><b>{friend.name}</b><small>Joined {formatDate(friend.joinedAt)}</small></div>
                <StagePill stage={stageText(friend, rules)} />
              </li>
            ))}
          </ul>
        )}
        {data.earned.points > 0 && <Link className="ref-claim" to="/customer/game-credit">Claim game credit →</Link>}
      </section>
      {rules.enabled && <p className="gc-muted gc-small">{smallPrint(rules)}</p>}
    </div>
  )
}

export function CustomerReferPage() {
  return (
    <AppLayout route="customer">
      <PageTitle picture="refer" title="Refer a Friend" />
      <BonusNotice />
      <PlayerReferrals />
    </AppLayout>
  )
}

// ===================== Supervisor =====================

const FIELDS = [
  { key: 'minDeposit', label: 'Minimum deposit', hint: 'Total the friend must deposit after signing up', money: true },
  { key: 'inviterReward', label: 'Player reward', hint: 'For the player who invited', money: true },
  { key: 'friendReward', label: 'Friend reward', hint: 'For the new player', money: true },
  { key: 'monthlyLimit', label: 'Rewarded friends a month', hint: 'For each player; extra ones wait for the next month' },
  { key: 'regularDeposits', label: 'Deposits to be a regular player', hint: 'By the player who invites, in the last 30 days; 0 means anyone' },
]

const toDraft = (settings) => ({ enabled: settings.enabled, requireId: settings.requireId, ...Object.fromEntries(FIELDS.map(({ key }) => [key, String(settings[key])])) })

function ReferralSettings({ settings, pointsPerDollar, onSaved }) {
  const [draft, setDraft] = useState(() => toDraft(settings))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const problem = settingsProblem(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(settings))
  const most = problem ? null : (Number(draft.inviterReward) + Number(draft.friendReward)) * Number(draft.monthlyLimit)
  const change = (changes) => { setStatus(''); setError(''); setDraft((current) => ({ ...current, ...changes })) }

  const save = async (event) => {
    event.preventDefault()
    if (problem || !dirty) return
    setSaving(true)
    setError('')
    try {
      const body = { enabled: draft.enabled, requireId: draft.requireId, ...Object.fromEntries(FIELDS.map(({ key }) => [key, Number(draft[key])])) }
      const result = await requestJson(API.Settings, 'supervisor', { method: 'PUT', body: JSON.stringify(body) })
      setDraft(toDraft(result.settings))
      setStatus(result.settings.enabled ? 'Saved. Players see the new offer now.' : 'Saved. Refer a Friend is off.')
      notifyAuditLogUpdated()
      onSaved(result.settings)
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
        <em>{draft.enabled ? 'On: players can invite friends' : 'Off: players cannot invite'}</em>
      </label>
      <label className="gc-toggle">
        <input type="checkbox" checked={draft.requireId} onChange={(event) => change({ requireId: event.target.checked })} />
        <span aria-hidden="true" />
        <em>{draft.requireId ? 'On: the friend must also verify their ID (on the Birthday Rewards page)' : 'Off: only friends who signed up before the new ID rule can skip the ID check'}</em>
      </label>
      <SettingSuggestions kind="referrals" draft={draft} onChoose={change} />
      <div className="ref-fields">
        {FIELDS.map(({ key, label, hint, money }) => (
          <label key={key}>
            <b>{label}</b>
            <span className="gc-money">{money && <span>$</span>}<input inputMode="numeric" value={draft[key]} onChange={(event) => change({ [key]: event.target.value.replace(/\D/g, '').slice(0, 5) })} /></span>
            <small>{hint}</small>
          </label>
        ))}
      </div>
      {most !== null && <p className="gc-muted gc-small">Costs at most {formatMoney(most)} a month for each player who invites. $1 = {Number(pointsPerDollar).toLocaleString('en-US')} points, from Game Credit.</p>}
      {(problem || error) && <p className="gc-error" role="alert">{problem || error}</p>}
      {status && <div className="status-banner success" role="status">{status}</div>}
      <div className="ref-save">
        <span className="gc-muted gc-small">{settings.updatedBy ? `Last changed by ${settings.updatedBy}` : ''}</span>
        <button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  )
}

function SupervisorReferrals() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => requestJson(API.Manage, 'supervisor')
    .then((result) => { setData(result); setError('') })
    .catch((problem) => setError(problem.message)), [])
  useEffect(() => { load() }, [load])

  const act = async (id, action) => {
    setBusy(true)
    try {
      await requestJson(API.Change(id, action), 'supervisor', { method: 'POST' })
      notifyAuditLogUpdated()
      await load()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
      setConfirming(null)
    }
  }

  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  const { settings, totals, referrals } = data

  return (
    <>
      <section className="supervisor-audit-panel card-light gc-supervisor">
        <h2 className="ref-title">Settings</h2>
        <MasterOnly><ReferralSettings settings={settings} pointsPerDollar={data.pointsPerDollar} onSaved={(saved) => { setData((current) => ({ ...current, settings: saved })); load() }} /></MasterOnly>
      </section>
      <section className="supervisor-audit-panel card-light gc-supervisor ref-second">
        <div className="ref-head">
          <h2 className="ref-title">Referrals</h2>
          <div className="ref-totals">
            {totals.toApprove > 0 && <span className="ref-flag">To approve <b>{totals.toApprove}</b></span>}
            <span>Friends joined <b>{totals.friends}</b></span>
            <span>Rewarded <b>{totals.rewarded}</b></span>
            <span>Given this month <b>{formatMoney(totals.costThisMonth)}</b></span>
            <span>Given in total <b>{formatMoney(totals.cost)}</b></span>
          </div>
        </div>
        {error && <div className="status-banner error" role="alert">{error}</div>}
        {referrals.length === 0 ? <p className="gc-muted">No one has used a referral code yet.</p> : (
          <table className="data-table gc-table">
            <thead><tr><th>Invited by</th><th>Friend</th><th>Joined</th><th>Deposited</th><th>Status</th><th>Given</th><th /></tr></thead>
            <tbody>
              {referrals.map((row) => (
                <tr key={row.id}>
                  <td data-label="Invited by"><b>{row.inviter.name}</b><small>{row.inviter.phone}</small><small>{row.inviter.recentDeposits} deposit{row.inviter.recentDeposits === 1 ? '' : 's'} in 30 days</small></td>
                  <td data-label="Friend"><b>{row.friend.name}</b><small>{row.friend.phone}</small>{row.friend.playedBefore && <small className="ref-flag">Already played before signing up</small>}</td>
                  <td data-label="Joined">{formatDate(row.joinedAt)}</td>
                  <td data-label="Deposited">{formatMoney(row.deposited)}</td>
                  <td data-label="Status"><StagePill stage={stageText(row, settings, { staff: true })} />{row.blockReason && <small>{row.blockReason}{row.decidedBy ? ` (${row.decidedBy})` : ''}</small>}</td>
                  <td data-label="Given">{row.dollars ? formatMoney(row.dollars) : '—'}</td>
                  <td className="gc-view-cell">
                    {row.stage === 'blocked'
                      ? <button type="button" className="gc-btn" disabled={busy} onClick={() => act(row.id, 'allow')}>Allow</button>
                      : confirming === row.id
                        ? <span className="ref-confirm"><button type="button" className="gc-btn is-no" disabled={busy} onClick={() => act(row.id, 'block')}>{row.dollars ? `Block and take back ${formatMoney(row.dollars)}` : 'Yes, block'}</button><button type="button" className="gc-btn" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button></span>
                        : (
                          <span className="ref-confirm">
                            {row.canApprove && <button type="button" className="gc-btn is-ok" disabled={busy} onClick={() => act(row.id, 'approve')}>Approve {[settings.inviterReward, settings.friendReward].filter(Boolean).map(formatMoney).join(' + ')}</button>}
                            <button type="button" className="gc-btn" disabled={busy} onClick={() => setConfirming(row.id)}>Block</button>
                          </span>
                        )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}

export function SupervisorReferralsPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="refer">Refer a Friend</StaffTitle></div>
      <p className="gc-intro">Players invite friends with their own link. When the friend has signed up and deposited enough, and the player who invited them is a regular player, you get a request to approve the reward.</p>
      <SupervisorReferrals />
    </AppLayout>
  )
}
