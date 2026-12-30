import { staffPath, staffToken } from '../../staffRole'
import { mayOpenPage, useStaffAccess } from '../../staffAccess'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import config from '../../config'
import { taskDone } from '../../taskDone'
import { useMasterAccess } from '../../bannerAccess'
import { ViewOnlyNote } from '../ui/MasterOnly'
import { ViewOnlyContext, useViewOnly } from '../../viewOnly'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { DAY_NAMES, MAX_TITLE, PROMO_NAMES, PROMO_PICTURES, TIMES, cardState, clockLabel, costText, daysText, dollarsToPoints, draftProblem, entriesText, formatMoney, formatPoints, fromDraft, groupWinners, hourLabel, matchesSearch, pointsToDollars, reasonText, toDraft, usualOffer } from '../../promos'
import { useRoomFeatures, isOn } from '../../roomFeatures'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { Icon } from '../ui/Icon'
import { PageTitle, TilePicture } from '../ui/PageTitle'
import { ChampionshipBanner } from '../ui/ChampionshipBanner'
import { PromoCard, useMyPromos } from '../ui/PromoCard'
import { PromoPictureEditor } from '../ui/PromoPictureEditor'
import { CommentPromo, CommentWinners, useCommentRewards } from './CommentPromo'
import { ChampionshipBoard, ChampionshipPromo, useChampionship } from './ChampionshipPromo'
import { OFF_FIRST, CreatePromo, PromoListHead, PromoShell, PromoTiles, PromosHero } from './PromoShell'
import { BonusNotice } from '../ui/BonusRules'
import { SettingSuggestions } from '../ui/SettingSuggestions'
import './GameCredit.css'
import './Promos.css'

const API = config.REST_API.Promos
const SHOWN = 100

async function request(url, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${staffToken()}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  taskDone('supervisor', options.method)
  return data
}

// ===================== Player =====================

export function CustomerPromosPage() {
  const { promos: all, championship, reload } = useMyPromos(true)
  const promos = all && all.filter((promo) => !promo.ended)
  // Nothing is on (an old link or bookmark): there is no page to show.
  if (promos && promos.length === 0 && !championship) return <Navigate to="/customer" replace />
  return (
    <AppLayout route="customer">
      <PageTitle picture="promos" title="Promos" />
      <BonusNotice />
      {!promos ? <GlobalLoader message="Loading..." /> : (
        <div className="promo-page">
          {championship && <ChampionshipBanner championship={championship} />}
          <div className="promo-list">{promos.map((promo) => <PromoCard key={promo.kind} promo={promo} onOver={reload} detailed />)}</div>
          {promos.some((promo) => promo.kind !== 'login_bonus') && <p className="promo-note">
            <b>How it works.</b> Points come by themselves after we check your deposit, usually within 15 minutes. The time PayFe received your deposit decides who was first.
            {promos.filter((promo) => promo.kind !== 'login_bonus').length > 1 && ' A deposit that fits two promos gets the bigger one.'} A refunded deposit does not count. <Link to="/customer/game-credit">Claim game credit →</Link>
          </p>}
        </div>
      )}
    </AppLayout>
  )
}

// ===================== Supervisor: settings =====================

const formatTime = (value) => new Date(value).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })
const formatShort = (value) => new Date(value).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const formatDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })

function Choice({ label, options, value, onChange }) {
  return (
    <fieldset className="pm-choice">
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <button key={String(option.value)} type="button" className={option.value === value ? 'is-on' : undefined} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
        ))}
      </div>
    </fieldset>
  )
}

function NumberField({ label, hint, money, value, onChange, max = 6, placeholder }) {
  return (
    <label className="pm-field">
      <b>{label}</b>
      <span className="gc-money">{money && <span>$</span>}<input inputMode="numeric" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, max))} /></span>
      {hint && <small>{hint}</small>}
    </label>
  )
}

// The points again, in dollars. What is typed stays as typed while it means the same points.
function AmountField({ points, pointsPerDollar, onChange }) {
  const [typed, setTyped] = useState('')
  const shown = typed && dollarsToPoints(typed, pointsPerDollar) === points ? typed : points ? String(pointsToDollars(points, pointsPerDollar)) : ''
  const type = (value) => {
    const text = value.replace(/[^\d.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1').slice(0, 9)
    setTyped(text)
    onChange(dollarsToPoints(text, pointsPerDollar))
  }
  return (
    <label className="pm-field">
      <b>Amount in dollars</b>
      <span className="gc-money"><span>$</span><input inputMode="decimal" value={shown} onChange={(event) => type(event.target.value)} /></span>
      <small>Changes with the points</small>
    </label>
  )
}

const ABOUT = {
  first_players: 'Give bonus points to the first players who make the minimum deposit.',
  happy_hour: 'Give bonus points for deposits made during the hours you choose.',
  login_bonus: 'Give bonus points to the first players who log in. No deposit needed.',
}

function promoTiles({ kind, rules, taken, enabled }, pointsPerDollar, today) {
  const deposit = { icon: 'wallet', label: 'Min Deposit', value: formatMoney(rules.minDeposit) }
  const points = { icon: 'coins', label: 'Points', value: formatPoints(rules.points), note: `Worth ${formatMoney(Math.round((rules.points / pointsPerDollar) * 100) / 100)}` }
  if (kind !== 'happy_hour') {
    return [{ icon: 'users', label: 'Players', value: formatPoints(rules.players) }, ...(kind === 'login_bonus' ? [] : [deposit]), points, { icon: 'check', label: 'Spots Left', value: enabled ? formatPoints(Math.max(0, rules.players - taken)) : '–' }]
  }
  return [
    { icon: 'calendar', label: 'Time', value: `${clockLabel(rules.fromHour)} – ${rules.toHour === 24 ? 'Midnight' : clockLabel(rules.toHour)}`, note: daysText(rules, today) },
    deposit, points, { icon: 'users', label: 'Daily Limit', value: rules.players ? formatPoints(rules.players) : 'No Limit' },
  ]
}

function PromoSettings({ promo, pointsPerDollar, today, latestRun, onSaved, onWinners, onRemoved, open, onOpen, edit }) {
  const { kind } = promo
  const viewOnly = useViewOnly()
  const [draft, setDraft] = useState(() => toDraft(promo))
  const [editing, setEditing] = useState(Boolean(edit))
  const [removing, setRemoving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  // "Add Promo" for this type opens its settings.
  const [asked, setAsked] = useState(edit)
  if (edit !== asked) { setAsked(edit); if (edit) setEditing(true) }
  const problem = draftProblem(kind, draft, today)
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(promo))
  const change = (changes) => { setStatus(''); setError(''); setRemoving(false); setDraft((current) => ({ ...current, ...changes })) }
  const toggleDay = (day) => change({ days: draft.days.includes(day) ? draft.days.filter((item) => item !== day) : [...draft.days, day].sort() })
  const switching = draft.enabled !== promo.enabled
  const cancelEdit = () => { change(toDraft(promo)); setEditing(false) }

  const save = async (event) => {
    event.preventDefault()
    if (problem || !dirty || saving) return
    setSaving(true)
    setError('')
    try {
      const { promo: saved } = await request(API.Save(kind), { method: 'PUT', body: JSON.stringify(fromDraft(kind, draft)) })
      await onSaved()
      setDraft(toDraft(saved))
      setEditing(false)
      setStatus(!switching ? kind === 'login_bonus' ? 'Saved. Players who log in now follow the new settings.' : 'Saved. New deposits follow the new settings.' : saved.enabled ? 'Switched on. Players can see it now.' : 'Switched off. Players no longer see it.')
      notifyAuditLogUpdated()
    } catch (problem_) {
      setError(problem_.message)
    } finally {
      setSaving(false)
    }
  }
  const takeOff = async () => {
    await request(API.Remove(kind), { method: 'POST' })
    notifyAuditLogUpdated()
    await onRemoved(kind)
  }
  const remove = async () => {
    setSaving(true)
    setError('')
    try {
      await takeOff()
    } catch (problem_) {
      setError(problem_.message)
      setSaving(false)
    }
  }

  let state = cardState(promo)
  if (switching) state = { ...state, tone: 'wait', line: draft.enabled ? 'Not live yet. Press Switch on to start it.' : 'Still live. Press Switch off to stop it.' }

  return (
    <PromoShell id={kind} picture={PROMO_PICTURES[kind]} title={PROMO_NAMES[kind]} about={ABOUT[kind]} state={state} open={open} onOpen={onOpen} on={draft.enabled} onSwitch={(enabled) => change({ enabled })} live={promo.enabled} onRemove={takeOff}>
      <form onSubmit={save} noValidate>
        {switching && (
          <div className="pm-confirm">
            <p>{draft.enabled ? `Check the settings below first. Players will see it as soon as you switch it on.${kind === 'login_bonus' && latestRun ? ' Players who already got it do not get it again.' : ''}` : 'Players will stop seeing it. They keep the points they already won.'}</p>
            {problem && <p className="gc-error" role="alert">{problem}</p>}
            <div>
              <button type="submit" className="gc-primary" disabled={saving || Boolean(problem)}>{saving ? 'Saving…' : draft.enabled ? 'Switch on' : 'Switch off'}</button>
              <button type="button" className="gc-secondary" disabled={saving} onClick={() => change({ enabled: promo.enabled })}>Cancel</button>
            </div>
          </div>
        )}
        {!editing && (
          <>
            <PromoTiles tiles={promoTiles(promo, pointsPerDollar, today)} />
            <div className="pm-buttons">
              {!viewOnly && <button type="button" onClick={() => { setStatus(''); setRemoving(false); setEditing(true) }}><Icon name="edit" /> Edit</button>}
              <button type="button" className="is-wide" disabled={!latestRun} onClick={() => onWinners(latestRun.id)}><Icon name="chart" /> View Entries ({entriesText(promo, latestRun)})</button>
              {!viewOnly && <button type="button" className="is-red" onClick={() => { setStatus(''); setRemoving(true) }}><Icon name="trash" /> Remove</button>}
            </div>
            {latestRun?.waiting > 0 && <button type="button" className="gc-link pm-waiting" onClick={() => onWinners(latestRun.id)}>{formatPoints(latestRun.waiting)} to approve →</button>}
            {removing && promo.enabled && <p className="pm-note" role="alert">{OFF_FIRST}</p>}
            {removing && !promo.enabled && (
              <div className="pm-confirm is-red" role="alert">
                <p><b>Remove {PROMO_NAMES[kind]}?</b> It leaves this list. Players keep the points they won. You can add it again at any time.</p>
                <div>
                  <button type="button" className="gc-btn is-no" disabled={saving} onClick={remove}>{saving ? 'Removing…' : 'Yes, remove'}</button>
                  <button type="button" className="gc-btn" disabled={saving} onClick={() => setRemoving(false)}>Cancel</button>
                </div>
              </div>
            )}
          </>
        )}
        {editing && (
          <>
            <SettingSuggestions kind={kind} draft={draft} onChoose={change} />
            <div className={`pm-fields is-${kind}`}>
              {kind !== 'happy_hour' && <NumberField label="How many players" value={draft.players} onChange={(players) => change({ players })} />}
              {kind === 'happy_hour' && ['fromHour', 'toHour'].map((key) => (
                <label className="pm-field" key={key}>
                  <b>{key === 'fromHour' ? 'From' : 'Until'}</b>
                  <select value={draft[key]} onChange={(event) => change({ [key]: Number(event.target.value) })}>
                    {Array.from({ length: 24 }, (_, index) => index + (key === 'toHour' ? 1 : 0)).map((hour) => <option key={hour} value={hour}>{hour === 24 ? 'Midnight' : hourLabel(hour)}</option>)}
                  </select>
                </label>
              ))}
              {kind !== 'login_bonus' && <NumberField label="Minimum deposit" money value={draft.minDeposit} onChange={(minDeposit) => change({ minDeposit })} />}
              <NumberField label="Points" hint={kind === 'login_bonus' ? 'For each player' : Number(draft.points) ? `Worth ${formatMoney(Math.round((Number(draft.points) / pointsPerDollar) * 100) / 100)}` : ''} max={7} value={draft.points} onChange={(points) => change({ points })} />
              {kind === 'login_bonus' && <AmountField points={draft.points} pointsPerDollar={pointsPerDollar} onChange={(points) => change({ points })} />}
              {kind === 'happy_hour' && <NumberField label="Most players a day" hint="Empty means no limit" placeholder="No limit" value={draft.players} onChange={(players) => change({ players })} />}
            </div>
            {kind === 'happy_hour' && (
              <fieldset className="pm-choice pm-days">
                <legend>Days</legend>
                <div>{[1, 2, 3, 4, 5, 6, 0].map((day) => <button key={day} type="button" className={draft.days.includes(day) ? 'is-on' : undefined} aria-pressed={draft.days.includes(day)} onClick={() => toggleDay(day)}>{DAY_NAMES[day]}</button>)}</div>
                <label className="pm-last">Last day <input type="date" min={today} value={draft.lastDay} onChange={(event) => change({ lastDay: event.target.value })} />
                  {draft.lastDay
                    ? <button type="button" className="gc-link" onClick={() => change({ lastDay: '' })}>Clear</button>
                    : <button type="button" className="gc-link" onClick={() => change({ lastDay: today, days: [0, 1, 2, 3, 4, 5, 6] })}>Today only</button>}
                </label>
                <small>{draft.days.length ? `${daysText(draft, today)}${draft.lastDay ? '' : ', until you switch it off'}` : ''}</small>
              </fieldset>
            )}
            {kind !== 'login_bonus' && <Choice label={kind === 'happy_hour' ? 'Each player gets it, per day' : 'Each player gets it'} options={TIMES} value={draft.times} onChange={(times) => change({ times })} />}
            {kind !== 'login_bonus' && <Choice label="Give the points" options={[{ value: false, label: 'Automatically' }, { value: true, label: 'After approval' }]} value={draft.approval} onChange={(approval) => change({ approval })} />}
            <label className="pm-field pm-title">
              <b>Title players see</b>
              <input type="text" maxLength={MAX_TITLE} placeholder={problem ? 'Your own title' : usualOffer({ kind, ...fromDraft(kind, draft) }).title} value={draft.title} onChange={(event) => change({ title: event.target.value })} />
              <small>{draft.title.trim() ? 'The points and the rules stay below your title.' : 'Empty means the usual title.'} Up to {MAX_TITLE} letters.</small>
            </label>
            {!problem && <p className="pm-cost">{costText(kind, draft, pointsPerDollar)}</p>}
            {!switching && problem && <p className="gc-error" role="alert">{problem}</p>}
            <div className="pm-actions">
              <button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : !switching ? 'Save changes' : draft.enabled ? 'Switch on' : 'Switch off'}</button>
              <button type="button" className="gc-secondary" disabled={saving} onClick={cancelEdit}>{dirty ? 'Cancel' : 'Close'}</button>
            </div>
          </>
        )}
        {status && <div className="status-banner success" role="status">{status}</div>}
        {error && <p className="gc-error" role="alert">{error}</p>}
        {editing && promo.updatedBy && <p className="gc-muted gc-small">Last changed by {promo.updatedBy}</p>}
      </form>
      {editing && <p className="gc-muted gc-small pm-foot">{kind === 'login_bonus' ? 'Points come by themselves when a player opens the app, one time for each player. Only approved players get it. A player who has not loaded $25 yet, or a Bronze player who already got $25 in their 30 days, does not get it and takes no spot. It switches itself off when all spots are taken.' : `nly deposits sent while a promo is on count, before fees, from players who signed up. Times are US Eastern. ${kind === 'happy_hour' && !Number(draft.players) ? 'Points are given as soon as PayFe tells us about the deposit, usually within a few minutes.' : 'A deposit is checked for about 10 minutes before the points are given.'} A refund takes the points back. A deposit that fits both promos gets the bigger one.`}</p>}
      {editing && <PromoPictureEditor promo={promo} rules={fromDraft(kind, draft)} onSaved={onSaved} />}
    </PromoShell>
  )
}

// ===================== Supervisor: winners =====================

const STATUS = {
  checking: { label: 'Checking spot', tone: 'pending' },
  waiting: { label: 'To approve', tone: 'pending' },
}
const Pill = ({ status, points }) => <span className={`gc-pill is-${STATUS[status]?.tone || 'completed'}`}>{STATUS[status]?.label || `+${formatPoints(points)} points`}</span>

function AwardActions({ award, busy, confirming, setConfirming, act }) {
  if (useViewOnly() || award.status === 'checking') return null
  if (confirming === award.id) {
    return (
      <span className="pm-row-actions">
        <button type="button" className="gc-btn is-no" disabled={busy} onClick={() => act(award.id, 'remove')}>{award.status === 'given' ? `Take back ${formatPoints(award.points)}` : 'Yes, remove'}</button>
        <button type="button" className="gc-btn" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
      </span>
    )
  }
  return (
    <span className="pm-row-actions">
      {award.status === 'waiting' && <button type="button" className="gc-btn is-ok" disabled={busy} onClick={() => act(award.id, 'approve')}>Approve</button>}
      <button type="button" className="gc-btn" disabled={busy} onClick={() => setConfirming(award.id)}>Remove</button>
    </span>
  )
}

function Winners({ runId, runs, onChoose, onChanged }) {
  const viewOnly = useViewOnly()
  const [day, setDay] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('winners')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(null)
  const [limit, setLimit] = useState(SHOWN)
  const [confirming, setConfirming] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => request(API.Run(runId, day))
    .then((result) => { setData(result); setError('') })
    .catch((problem) => setError(problem.message)), [runId, day])
  useEffect(() => {
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, 30000)
    return () => clearInterval(timer)
  }, [load])

  const change = async (work) => {
    setBusy(true)
    try {
      await work()
      notifyAuditLogUpdated()
      await Promise.all([load(), onChanged()])
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
      setConfirming(null)
    }
  }
  const act = (id, action) => change(() => request(API.Award(id, action), { method: 'POST' }))
  const players = useMemo(() => groupWinners(data?.winners || []), [data])

  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  const { run } = data
  const daily = run.kind === 'happy_hour'
  const login = run.kind === 'login_bonus'
  const places = !daily || run.rules.players > 0
  const when = login ? 'Logged in (US Eastern)' : 'Sent (US Eastern)'
  const given = players.reduce((sum, player) => sum + player.points, 0)
  const waiting = data.winners.filter((award) => award.status === 'waiting')
  const missed = [...data.missed, ...data.removed.map((award) => ({ ...award, reason: 'removed' }))]
  const winnersShown = players.filter((player) => matchesSearch(player, search))
  const missedShown = missed.filter((row) => matchesSearch(row, search))
  const list = tab === 'winners' ? winnersShown : missedShown
  const sameKind = runs.filter((item) => item.kind === run.kind)

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor">
      <button type="button" className="gc-link pm-back" onClick={() => onChoose(null)}>← Back to promos</button>
      <div className="pm-head">
        <TilePicture name={PROMO_PICTURES[run.kind]} className="is-row" />
        <div>
          <h2>{PROMO_NAMES[run.kind]}</h2>
          <p>{formatShort(run.startedAt)} to {run.endedAt ? formatShort(run.endedAt) : 'now (still on)'}</p>
        </div>
      </div>
      <div className="pm-pickers">
        {sameKind.length > 1 && (
          <label>Promo<select value={run.id} onChange={(event) => { setDay(''); setData(null); onChoose(Number(event.target.value)) }}>
            {sameKind.map((item) => <option key={item.id} value={item.id}>{formatShort(item.startedAt)}{item.endedAt ? '' : ' (on now)'}</option>)}
          </select></label>
        )}
        {daily && <label>Day<select value={run.day} onChange={(event) => setDay(event.target.value)}>{run.days.map((item) => <option key={item} value={item}>{formatDay(item)}</option>)}</select></label>}
      </div>
      <div className="pm-sum">
        <span>{places ? <><b>{formatPoints(players.length)}</b> of {formatPoints(run.rules.players)} spots taken</> : <><b>{formatPoints(players.length)}</b> {players.length === 1 ? 'player' : 'players'}</>}</span>
        <span>Given: <b>{formatPoints(given)}</b> points ({formatMoney(Math.round((given / data.pointsPerDollar) * 100) / 100)})</span>
        {!viewOnly && waiting.length > 0 && <button type="button" className="gc-btn is-ok" disabled={busy} onClick={() => change(() => request(API.ApproveAll(run.id), { method: 'POST', body: JSON.stringify({ day: run.day }) }))}>Approve all {waiting.length}</button>}
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      <div className="gc-tabs pm-tabs" role="tablist">
        {[['winners', 'Winners', players.length], ['missed', 'Did not get it', data.missedTotal + data.removed.length]].map(([key, label, amount]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'is-on' : undefined} onClick={() => { setTab(key); setLimit(SHOWN) }}>{label} ({formatPoints(amount)})</button>
        ))}
      </div>
      <input type="search" className="pm-search" placeholder="Search name or phone" aria-label="Search name or phone" value={search} onChange={(event) => { setSearch(event.target.value); setLimit(SHOWN) }} />
      {list.length === 0 ? <p className="gc-muted">{search ? 'Nobody found.' : tab === 'winners' ? login ? 'No winners yet. Players show here as soon as they open the app.' : 'No winners yet. A new deposit shows here a few minutes after it is sent.' : 'Nobody missed it.'}</p> : (
        <table className="data-table gc-table pm-table">
          <thead><tr>{tab === 'winners' && places && <th>Place</th>}<th>Player</th>{!login && <th>Deposit</th>}<th>{when}</th><th>Result</th><th /></tr></thead>
          {tab === 'winners' ? (
            <tbody>
              {winnersShown.slice(0, limit).map((player) => {
                const [award] = player.awards
                const many = player.awards.length > 1
                const actions = { busy, confirming, setConfirming, act }
                return [
                  <tr key={player.phone}>
                    {places && <td data-label="Place" className="pm-place"><b>{player.place ?? '–'}</b></td>}
                    <td data-label="Player"><b>{player.name}</b><small>{player.phone}</small></td>
                    {!login && <td data-label="Deposit">{many ? `${player.awards.length} deposits` : formatMoney(award.deposit)}</td>}
                    <td data-label={when}>{many ? `First ${formatTime(award.at)}` : formatTime(award.at)}</td>
                    <td data-label="Result"><Pill status={player.status} points={player.points} />{!many && award.decidedBy && <small>By {award.decidedBy}</small>}</td>
                    <td className="gc-view-cell">{many
                      ? <button type="button" className="gc-btn" aria-expanded={open === player.phone} onClick={() => setOpen(open === player.phone ? null : player.phone)}>{open === player.phone ? 'Hide deposits' : 'See deposits'}</button>
                      : <AwardActions award={award} {...actions} />}</td>
                  </tr>,
                  ...(many && open === player.phone ? player.awards.map((item) => (
                    <tr key={item.id} className="pm-sub">
                      {places && <td className="pm-empty" />}
                      <td className="pm-empty" />
                      <td data-label="Deposit">{formatMoney(item.deposit)}</td>
                      <td data-label="Sent (US Eastern)">{formatTime(item.at)}</td>
                      <td data-label="Result"><Pill status={item.status} points={item.points} /></td>
                      <td className="gc-view-cell"><AwardActions award={item} {...actions} /></td>
                    </tr>
                  )) : []),
                ]
              })}
            </tbody>
          ) : (
            <tbody>
              {missedShown.slice(0, limit).map((row, index) => (
                <tr key={`${row.phone}-${row.at}-${index}`}>
                  <td data-label="Player"><b>{row.name}</b><small>{row.phone}</small></td>
                  {!login && <td data-label="Deposit">{formatMoney(row.deposit)}</td>}
                  <td data-label={when}>{formatTime(row.at)}</td>
                  <td data-label="Result">{reasonText(row)}{row.decidedBy && <small>By {row.decidedBy}</small>}</td>
                  <td className="gc-view-cell">{!viewOnly && row.id && <button type="button" className="gc-btn" disabled={busy} onClick={() => act(row.id, 'restore')}>Give back</button>}</td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      )}
      {list.length > limit && <button type="button" className="gc-secondary is-wide" onClick={() => setLimit(limit + SHOWN)}>Show more ({formatPoints(list.length - limit)} left)</button>}
    </section>
  )
}

function SupervisorPromos() {
  const viewOnly = useViewOnly()
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const runId = Number(params.get('winners')) || null
  const postId = Number(params.get('comments')) || null
  const { features } = useRoomFeatures('supervisor')
  const access = useStaffAccess()
  const comments = useCommentRewards(isOn(features, 'community_feed'))
  const { contest, load: loadContest, send: sendContest } = useChampionship()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [show, setShow] = useState('all')
  // The card that is open: at first the promo that is on, null for none.
  const [chosen, setChosen] = useState(undefined)
  // Promos added again on this visit, and how often "Add Promo" asked for each one.
  const [asked, setAsked] = useState({})
  const load = useCallback(() => request(API.Manage).then((result) => { setData(result); setError('') }).catch((problem) => setError(problem.message)), [])
  useEffect(() => { load() }, [load])
  const choose = (id, list = 'winners') => { setParams(id ? { [list]: String(id) } : {}); window.scrollTo(0, 0) }
  const chooseComments = (id) => choose(id, 'comments')

  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  if (runId) return <Winners key={runId} runId={runId} runs={data.runs} onChoose={choose} onChanged={load} />
  if (postId && comments.data) return <CommentWinners key={postId} postId={postId} rewards={comments.data.rewards} onChoose={chooseComments} onChanged={comments.load} />
  if (params.get('leaderboard') && contest) return <ChampionshipBoard contest={contest} load={loadContest} send={sendContest} onClose={() => choose(null)} />
  const latestComment = comments.data?.rewards[0]
  const cards = [
    ...data.promos.filter((promo) => !promo.removed || asked[promo.kind]).map((promo) => ({ key: promo.kind, name: PROMO_NAMES[promo.kind], on: promo.enabled, promo })),
    ...(comments.data ? [{ key: 'comment', name: 'Comment Reward', on: latestComment?.state === 'open' }] : []),
    ...(contest && (!contest.removed || asked.championship) ? [{ key: 'championship', name: 'Referral Championship', on: contest.enabled }] : []),
  ]
  if (chosen === undefined) setChosen(cards.find((card) => card.on)?.key || null)
  const open = chosen
  const shown = cards.filter((card) => (show === 'all' || (show === 'on') === card.on) && card.name.toLowerCase().includes(search.trim().toLowerCase()))
  const types = [
    { key: 'first_players', label: PROMO_NAMES.first_players, icon: 'present' },
    { key: 'happy_hour', label: PROMO_NAMES.happy_hour, icon: 'clock' },
    { key: 'login_bonus', label: PROMO_NAMES.login_bonus, icon: 'spark' },
    ...(comments.data ? [{ key: 'comment', label: 'Comment Reward', icon: 'message' }] : []),
    ...(isOn(features, 'referrals') && mayOpenPage(access, staffPath('/supervisor/referrals')) ? [{ key: 'referrals', label: 'Referral Bonus', icon: 'users' }] : []),
    ...(contest ? [{ key: 'championship', label: 'Referral Championship', icon: 'trophy' }] : []),
  ]
  const add = (type) => {
    if (type === 'referrals') { navigate(staffPath('/supervisor/referrals')); return }
    setShow('all')
    setSearch('')
    setChosen(type)
    setAsked((current) => ({ ...current, [type]: (current[type] || 0) + 1 }))
    setTimeout(() => document.getElementById(`promo-${type}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }
  const removed = async (kind) => {
    setAsked((current) => ({ ...current, [kind]: 0 }))
    setChosen((current) => (current === kind ? null : current))
    await load()
  }

  return (
    <div className="pm-page">
      <PromosHero />
      {(error || comments.error) && <div className="status-banner error" role="alert">{error || comments.error}</div>}
      {viewOnly ? <ViewOnlyNote /> : <CreatePromo types={types} onAdd={add} />}
      <PromoListHead count={cards.length} search={search} setSearch={setSearch} show={show} setShow={setShow} />
      <div className="pm-list">
        {shown.map(({ key, promo }) => {
          const card = { open: open === key, onOpen: () => setChosen(open === key ? null : key) }
          return promo
            ? <PromoSettings key={key} {...card} promo={promo} edit={asked[key]} pointsPerDollar={data.pointsPerDollar} today={data.today} latestRun={data.runs.find((run) => run.kind === key)} onSaved={load} onWinners={choose} onRemoved={removed} />
            : key === 'championship' ? <ChampionshipPromo key={key} {...card} contest={contest} send={sendContest} edit={asked[key]} onBoard={() => choose(1, 'leaderboard')} onReload={loadContest} onRemoved={() => removed(key)} />
            : <CommentPromo key={key} {...card} rewards={comments.data.rewards} pointsPerDollar={comments.data.pointsPerDollar} onSaved={comments.load} onWinners={chooseComments} />
        })}
        {!shown.length && <p className="gc-muted">{cards.length ? 'No promo found.' : viewOnly ? 'No promos yet.' : 'No promos yet. Add one above.'}</p>}
        {!viewOnly && shown.some((card) => !card.on && card.key !== 'comment') && <p className="gc-muted gc-small pm-swipe-tip">Swipe a hidden promo to the right to remove it.</p>}
      </div>
    </div>
  )
}

export function SupervisorPromosPage() {
  const isMaster = useMasterAccess()
  return (
    <AppLayout route="supervisor">
      <ViewOnlyContext.Provider value={isMaster === false}><SupervisorPromos /></ViewOnlyContext.Provider>
    </AppLayout>
  )
}
