import { onBasicPages, tokenRole } from '../../staffRole'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import config from '../../config'
import { taskDone } from '../../taskDone'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { GAME_CREDIT_CHANGED_EVENT, POINTS_CHANGED_EVENT } from '../../gameCreditEvents'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { useRemembered } from '../../useRemembered'
import { Icon } from '../ui/Icon'
import { BonusNotice, useBonus } from '../ui/BonusRules'
import { CopyButton } from '../ui/CopyButton'
import './GameCredit.css'
import { openLiveChat } from '../../liveChat'
import { isChatLocked, useRoomFeatures } from '../../roomFeatures'
import { trackEvent } from '../../analytics'
import { AwayNote, backAt, useAway } from '../ui/AwayNote'
import { DAY_NAMES, claimHours, isClaimOpen, timeLeft } from '../../claimDay'
import { useNow } from '../../useNow'
import { PageTitle, TilePicture, StaffTitle } from '../ui/PageTitle'
import { useRefreshes } from '../../live'
import { initials } from '../../initials'
import { inRoom, pickRoom, useStaffRooms } from '../../staffRooms'
import { formatSupportWaiting } from '../../supportChat'
import { RoomTabs } from '../ui/RoomTabs'
import { StaffSearch } from '../ui/StaffSearch'


const API = config.REST_API.GameCredit
const STATUS_LABELS = { pending: 'Pending', completed: 'Completed', cancelled: 'Cancelled', rejected: 'Rejected' }
const REJECT_SUGGESTIONS = ['Wrong Mobile ID', 'Game account not found', 'Duplicate request']

export async function requestJson(url, role, options = {}) {
  const token = localStorage.getItem(`p4p_${tokenRole(role)}_token`)
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || `Request failed (${response.status}).`)
  taskDone(role, options.method)
  return data
}

const formatPoints = (value) => Number(value || 0).toLocaleString('en-US')

export function formatDateTime(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function Coin({ name, size = 'md' }) {
  return <span className={`gc-coin gc-coin-${size}`} aria-hidden="true"><Icon name={name} /></span>
}

export function StatusPill({ status }) {
  return <span className={`gc-pill is-${status}`}>{STATUS_LABELS[status] || status}</span>
}

export function Modal({ label, onClose, children }) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="gc-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="gc-modal" role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </div>
  )
}

// ===================== Player =====================

function PlayerGameCredit() {
  const navigate = useNavigate()
  const [data, setData] = useRemembered('gameCredit')
  const refreshes = useRefreshes()
  const [loadError, setLoadError] = useState('')
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState({ game: '', gameUsername: null, note: '' })
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(null)
  const { features } = useRoomFeatures('customer')
  const [filter, setFilter] = useState('all')
  const [confirmCancel, setConfirmCancel] = useState(null)
  const [historyError, setHistoryError] = useState('')

  const load = useCallback(async () => {
    try {
      const next = await requestJson(API.Me, 'customer')
      setData(next)
      setLoadError('')
      return next
    } catch (error) {
      setLoadError(error.message)
      return null
    }
  }, [setData])

  useEffect(() => { load() }, [load, refreshes])

  const now = useNow()
  const claim = data?.claim
  const bonus = useBonus()
  const locked = bonus?.enough === false
  const away = useAway(data?.hours)
  const claimOpen = isClaimOpen(claim, now) && !locked && !away
  const available = data?.points.available ?? 0
  const pendingRequests = data?.requests.filter((request) => request.status === 'pending') || []
  const option = (claimOpen && data?.options.find((item) => item.amount === selected)) || null
  const history = (data?.requests || []).filter((request) => filter === 'all' || (filter === 'closed' ? ['cancelled', 'rejected'].includes(request.status) : request.status === filter))

  // Filled in with the Mobile ID we know for the chosen game, until the player types another.
  const knownId = data?.mobileIds?.[form.game] || ''
  const mobileId = form.gameUsername ?? knownId

  const choose = (amount) => {
    setSelected(amount)
    setFormError('')
    if (window.matchMedia('(max-width: 900px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!option) return
    if (!form.game) return setFormError('Choose your game.')
    if (!mobileId.trim()) return setFormError('Enter your Mobile ID. We need it to add your credit.')
    setSubmitting(true)
    setFormError('')
    try {
      const result = await requestJson(API.Request, 'customer', {
        method: 'POST',
        body: JSON.stringify({ amount: option.amount, ...form, gameUsername: mobileId }),
      })
      setSubmitted(result.request)
      trackEvent('claim_game_credit', { credit_amount: Number(option.amount) || 0, game_name: String(form.game || '').slice(0, 60) })
      setSelected(null)
      setForm((current) => ({ ...current, gameUsername: null, note: '' }))
      window.dispatchEvent(new Event(POINTS_CHANGED_EVENT))
      await load()
    } catch (error) {
      setFormError(error.message)
      load()
    } finally {
      setSubmitting(false)
    }
  }

  const cancelRequest = async (request) => {
    setHistoryError('')
    try {
      await requestJson(API.Cancel(request.id), 'customer', { method: 'POST' })
      setConfirmCancel(null)
      window.dispatchEvent(new Event(POINTS_CHANGED_EVENT))
      await load()
    } catch (error) {
      setHistoryError(error.message)
      setConfirmCancel(null)
      load()
    }
  }

  if (!data) {
    return loadError
      ? <div className="status-banner error" role="alert">{loadError}</div>
      : <GlobalLoader message="Loading..." />
  }

  return (
    <>
    <BonusNotice where="claims" />
    <div className={`gc-player ${option ? 'has-selection' : ''}`}>
      <div className="gc-stats">
        <div className="gc-stat is-gold">
          <TilePicture name="points" className="is-row" />
          <div>
            <small>Available points</small>
            <b>{formatPoints(available)}</b>
            {data.points.held > 0 && <span className="gc-hold">{formatPoints(data.points.held)} on hold</span>}
          </div>
        </div>
        <div className="gc-stat">
          <Coin name="pending" />
          <div>
            <small>Pending requests</small>
            <b>{pendingRequests.length}</b>
            <span className="gc-hold is-plain">{pendingRequests.length ? 'Waiting for review' : 'Nothing waiting'}</span>
          </div>
        </div>
        <ol className="gc-how">
          <li><i>1</i>Pick an amount and enter your game details.</li>
          <li><i>2</i>Your points go on hold while we check it.</li>
          <li><i>3</i>We add the credit and you get a notification.</li>
        </ol>
      </div>

      {away && <AwayNote hours={data.hours} />}

      {claim && claim.day !== null && !locked && !away && (
        <p className={`gc-when${claimOpen ? ' is-open' : ''}`} role="status">
          <Coin name={claimOpen ? 'check' : 'pending'} size="sm" />
          <span>
            <b>{claimOpen ? 'Claims are open now' : `Claims open in ${timeLeft(claim.opensAt, now)}`}</b>
            {` · Every ${claimHours(claim.day)}.${claimOpen ? '' : ' Your points keep adding up until then.'}`}
          </span>
        </p>
      )}

      <div className="gc-work">
        <section className="gc-options" aria-label="Game credit amounts">
          <div className="gc-section-head">
            <h2>Choose an amount <span>· {formatPoints(data.pointsPerDollar)} {data.pointsPerDollar === 1 ? 'point' : 'points'} = $1</span></h2>
            <a className="gc-jump" href="#gc-history">My requests</a>
          </div>
          <p className="gc-muted gc-small">You claim round dollar amounts. What is left over, cents too, stays in your points and keeps adding up.</p>
          {data.options.length === 0 ? (
            <p className="gc-muted">Game credit isn’t available right now. Please check back later.</p>
          ) : (
            <div className="gc-grid">
              {data.options.map((item) => {
                const short = item.points - available
                const affordable = short <= 0
                return (
                  <button
                    key={item.amount}
                    type="button"
                    className={`gc-tile ${selected === item.amount ? 'is-selected' : ''}`}
                    disabled={!affordable || !claimOpen}
                    aria-pressed={selected === item.amount}
                    onClick={() => choose(item.amount)}
                  >
                    <TilePicture name="games" className="is-row" />
                    <b>${item.amount}</b>
                    <span>{formatPoints(item.points)} points</span>
                    {affordable
                      ? <em>{locked ? 'Locked' : away ? `Opens ${backAt(data.hours)}` : !claimOpen ? `Opens ${DAY_NAMES[claim.day]}` : selected === item.amount ? '✓ Chosen' : 'Choose'}</em>
                      : <small>Need {formatPoints(short)} more points</small>}
                  </button>
                )
              })}
            </div>
          )}
        </section>

        <aside className="gc-panel" aria-label="Request game credit">
          {!option ? (
            <div className="gc-panel-empty">
              <TilePicture name="games" className="is-row" />
              <p>{claimOpen ? 'Choose an amount to start your request.' : locked ? 'Claims open once you have loaded enough.' : away ? `You can send a request again from ${backAt(data.hours)} Eastern.` : `You can send a request on ${DAY_NAMES[claim.day]}.`}</p>
            </div>
          ) : (
            <form onSubmit={submit} noValidate>
              <button type="button" className="gc-back" onClick={() => setSelected(null)}>← Back to amounts</button>
              <h2>Request game credit</h2>
              <div className="gc-chosen">
                <TilePicture name="games" className="is-row" />
                <div><b>${option.amount} Game Credit</b><span>{formatPoints(option.points)} points</span></div>
              </div>
              <label className="gc-field">
                <span>Game</span>
                <select value={form.game} onChange={(event) => setForm({ ...form, game: event.target.value, gameUsername: null })}>
                  <option value="">Choose your game</option>
                  {data.games.map((game) => <option key={game} value={game}>{game}</option>)}
                </select>
              </label>
              <label className="gc-field">
                <span>Mobile ID</span>
                <input value={mobileId} maxLength={64} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck="false" aria-required="true" placeholder="Enter your Mobile ID" onChange={(event) => setForm({ ...form, gameUsername: event.target.value })} />
              </label>
              {knownId && mobileId === knownId && <p className="gc-muted gc-small gc-known">We filled in your Mobile ID. Check it before you send.</p>}
              <label className="gc-field">
                <span>Notes (optional)</span>
                <textarea value={form.note} maxLength={500} rows={2} placeholder="Anything we should know" onChange={(event) => setForm({ ...form, note: event.target.value })} />
              </label>
              <div className="gc-info">
                <Coin name="info" size="sm" />
                <span>{formatPoints(option.points)} points go on hold now. If the request is cancelled or rejected, you get them back.</span>
              </div>
              {formError && <p className="gc-error" role="alert">{formError}</p>}
              <button type="submit" className="gc-primary" disabled={submitting}>{submitting ? 'Sending…' : 'Submit Request'}</button>
            </form>
          )}
        </aside>
      </div>

      <section className="gc-history" id="gc-history" aria-label="My requests">
        <div className="gc-section-head">
          <h2>My requests</h2>
          <div className="gc-filters" role="tablist">
            {[['all', 'All'], ['pending', 'Pending'], ['completed', 'Completed'], ['closed', 'Cancelled / Rejected']].map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={filter === value} className={filter === value ? 'is-on' : ''} onClick={() => setFilter(value)}>{label}</button>
            ))}
          </div>
        </div>
        {historyError && <p className="gc-error" role="alert">{historyError}</p>}
        {history.length === 0 ? (
          <p className="gc-muted">{data.requests.length ? 'No requests here.' : 'You haven’t asked for game credit yet.'}</p>
        ) : (
          <ul className="gc-history-list">
            {history.map((request) => (
              <li key={request.id}>
                <TilePicture name="games" className="is-row" />
                <div className="gc-history-main">
                  <b>${request.amount} Game Credit <small>#{request.code}</small></b>
                  <span>{request.game} · {request.gameUsername}</span>
                  <span>{formatPoints(request.points)} points · {formatDateTime(request.createdAt)}</span>
                  {request.status === 'rejected' && <span className="gc-reason">{request.rejectReason} Points returned.</span>}
                  {request.status === 'cancelled' && <span>Points returned.</span>}
                </div>
                <div className="gc-history-side">
                  <StatusPill status={request.status} />
                  {request.status === 'pending' && (confirmCancel === request.id ? (
                    <span className="gc-confirm">
                      <button type="button" className="gc-link is-danger" onClick={() => cancelRequest(request)}>Yes, cancel</button>
                      <button type="button" className="gc-link" onClick={() => setConfirmCancel(null)}>Keep it</button>
                    </span>
                  ) : (
                    <button type="button" className="gc-link is-danger" onClick={() => setConfirmCancel(request.id)}>Cancel request</button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {submitted && (
        <Modal label="Request submitted" onClose={() => setSubmitted(null)}>
          <div className="gc-modal-center">
            <Coin name="pending" size="xl" />
            <h2>Request submitted!</h2>
            <p>Your ${submitted.amount} game credit request is waiting for review.</p>
          </div>
          <dl className="gc-kv">
            <div><dt>Request ID</dt><dd>#{submitted.code}</dd></div>
            <div><dt>Game</dt><dd>{submitted.game}</dd></div>
            <div><dt>Points on hold</dt><dd>{formatPoints(submitted.points)}</dd></div>
            <div><dt>Status</dt><dd><StatusPill status="pending" /></dd></div>
          </dl>
          <div className="gc-modal-actions">
            <button type="button" className="gc-primary" onClick={() => (isChatLocked(features) ? openLiveChat() : navigate('/customer/chat'))}><Icon name="message" /> Message P4P Team</button>
            <button type="button" className="gc-secondary" onClick={() => setSubmitted(null)}>Done</button>
          </div>
        </Modal>
      )}
    </div>
    </>
  )
}

export function CustomerGameCreditPage() {
  return (
    <AppLayout route="customer">
      <PageTitle picture="claim" title="Claim Game Credit" note="Turn your points into game credit. Our team checks each request and adds the credit for you." />
      <PlayerGameCredit />
    </AppLayout>
  )
}

// ===================== Supervisor: requests =====================

function RequestDetails({ request, startMode = 'view', onClose, onDone }) {
  const [mode, setMode] = useState(startMode)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [finished, setFinished] = useState(null)

  const act = async (action) => {
    setBusy(true)
    setError('')
    try {
      const result = action === 'complete'
        ? await requestJson(inRoom(API.Complete(request.id), request.room.id), 'supervisor', { method: 'POST' })
        : await requestJson(inRoom(API.Reject(request.id), request.room.id), 'supervisor', { method: 'POST', body: JSON.stringify({ reason }) })
      setFinished(result.request)
      onDone()
    } catch (error_) {
      setError(error_.message)
    } finally {
      setBusy(false)
    }
  }

  const shown = finished || request

  if (finished) {
    const completed = finished.status === 'completed'
    return (
      <Modal label={completed ? 'Request completed' : 'Request rejected'} onClose={onClose}>
        <div className="gc-modal-center">
          <span className={`gc-done-mark ${completed ? '' : 'is-rejected'}`}>{completed ? '✓' : '✕'}</span>
          <h2>{completed ? 'Request completed' : 'Request rejected'}</h2>
          <p>{completed
            ? `$${finished.amount} game credit was added for ${finished.player.name}.`
            : `${finished.player.name} was told why, and their points were returned.`}</p>
        </div>
        <dl className="gc-kv">
          <div><dt>Request ID</dt><dd>#{shown.code}</dd></div>
          <div><dt>Amount</dt><dd>${shown.amount} Game Credit</dd></div>
          <div><dt>{completed ? 'Points deducted' : 'Points returned'}</dt><dd>{formatPoints(shown.points)}</dd></div>
          <div><dt>Status</dt><dd><StatusPill status={shown.status} /></dd></div>
          <div><dt>{completed ? 'Completed' : 'Rejected'}</dt><dd>{formatDateTime(shown.processedAt)}</dd></div>
          <div><dt>Processed by</dt><dd>{shown.processedBy}</dd></div>
          {!completed && <div><dt>Reason</dt><dd>{shown.rejectReason}</dd></div>}
        </dl>
        <button type="button" className="gc-secondary is-wide" onClick={onClose}>Close</button>
      </Modal>
    )
  }

  return (
    <Modal label="Request details" onClose={onClose}>
      <div className="gc-modal-head">
        <h2>Request details</h2>
        <button type="button" className="gc-close" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <div className="gc-player-row">
        <div><b>{shown.player.name}</b><span>{shown.player.phone} · {shown.player.tier} tier</span></div>
        <div className="gc-right"><span>Request ID</span><b>#{shown.code}</b></div>
      </div>
      <dl className="gc-kv">
        <div><dt>Game</dt><dd>{shown.game}</dd></div>
        <div><dt>Mobile ID</dt><dd><span className="gc-id"><span className="gc-copyable">{shown.gameUsername}</span><CopyButton text={shown.gameUsername} /></span></dd></div>
        {shown.profileMobileId && <div className="gc-other-id"><dt>⚠ In Player Details</dt><dd><span className="gc-id"><span className="gc-copyable">{shown.profileMobileId}</span><CopyButton text={shown.profileMobileId} label="Mobile ID in Player Details" /></span></dd></div>}
        <div><dt>Amount</dt><dd>${shown.amount} Game Credit</dd></div>
        <div><dt>{shown.status === 'completed' ? 'Points deducted' : shown.status === 'pending' ? 'Points on hold' : 'Points (returned)'}</dt><dd>{formatPoints(shown.points)}</dd></div>
        <div><dt>Requested</dt><dd>{formatDateTime(shown.createdAt)}</dd></div>
        <div><dt>Status</dt><dd><StatusPill status={shown.status} /></dd></div>
        {shown.processedAt && <div><dt>{STATUS_LABELS[shown.status]}</dt><dd>{formatDateTime(shown.processedAt)}{shown.processedBy ? ` · ${shown.processedBy}` : ''}</dd></div>}
        {shown.rejectReason && <div><dt>Reason</dt><dd>{shown.rejectReason}</dd></div>}
      </dl>
      {shown.note && <div className="gc-note"><span>Player’s note</span>{shown.note}</div>}

      {shown.status === 'pending' && mode === 'view' && (
        <>
          <div className="gc-actions">
            <button type="button" className="gc-btn is-no" onClick={() => setMode('reject')} disabled={busy}>Reject…</button>
            <button type="button" className="gc-btn is-ok" onClick={() => act('complete')} disabled={busy}>{busy ? 'Saving…' : '✓ Mark as completed'}</button>
          </div>
          <p className="gc-muted gc-small">Add the credit in the game first, then mark it as completed. The held points are then used for good.</p>
        </>
      )}

      {shown.status === 'pending' && mode === 'reject' && (
        <div className="gc-reject">
          <label htmlFor="gc-reject-reason">Reason (the player sees this)</label>
          <div className="gc-suggestions">
            {REJECT_SUGGESTIONS.map((text) => <button key={text} type="button" onClick={() => setReason(text)}>{text}</button>)}
          </div>
          <textarea id="gc-reject-reason" rows={2} maxLength={255} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Why is this request rejected?" />
          <div className="gc-actions">
            <button type="button" className="gc-btn" onClick={() => { setMode('view'); setError('') }} disabled={busy}>Back</button>
            <button type="button" className="gc-btn is-no" onClick={() => act('reject')} disabled={busy || reason.trim().length < 3}>{busy ? 'Saving…' : 'Reject and return points'}</button>
          </div>
        </div>
      )}
      {error && <p className="gc-error" role="alert">{error}</p>}
    </Modal>
  )
}

// Completed claims, one slim row each, so staff can check many at a glance. A tap opens the rest.
function CompletedList({ requests, withRoom, onOpen }) {
  return (
    <div className="gc-done-list">
      <div className="gc-done-head" aria-hidden="true"><span>Player</span><span>Amount</span><span>Mobile ID</span><span>Date &amp; time</span></div>
      <ul>
        {requests.map((request) => {
          const at = new Date(request.processedAt)
          return (
            <li key={request.id}>
              <button type="button" onClick={() => onOpen(request)} aria-label={`${request.player.name}, $${request.amount}, ${request.gameUsername}, completed ${formatDateTime(request.processedAt)}. Open details`}>
                <span className="gc-done-name"><i><Icon name="check" /></i><b>{request.player.name}{withRoom && <small>{request.room.name}</small>}</b></span>
                <span className="gc-done-amount">${request.amount}</span>
                <span className="gc-done-id">{request.gameUsername}</span>
                <span className="gc-done-when">
                  <span><Icon name="calendar" />{at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                  <span><Icon name="pending" />{at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const STEP = 30 // rows at a time

const dayAndTime = (value) => {
  const at = new Date(value)
  return `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}

// One waiting (or cancelled) request. "Mark completed" asks once more, because it cannot be undone.
function RequestRow({ request, withRoom, busy, onComplete, onOpen, onReject }) {
  const [asking, setAsking] = useState(false)
  const [menu, setMenu] = useState(false)
  const pending = request.status === 'pending'
  const choose = (work) => { setMenu(false); work(request) }
  return (
    <li className="gc-request">
      <span className="person-mark" aria-hidden="true">{initials(request.player.name)}</span>
      <b className="gc-request-name">{request.player.name}</b>
      <b className="gc-request-amount">${Number(request.amount).toFixed(2)}</b>
      <div className="gc-request-more" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false) }} onKeyDown={(event) => { if (event.key === 'Escape') setMenu(false) }}>
        <button type="button" aria-expanded={menu} aria-label={`More for ${request.player.name}`} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
        {menu && <div className="gc-request-menu">
          <button type="button" onClick={() => choose(onOpen)}><Icon name="eye" />View details</button>
          {pending && <button type="button" className="is-no" onClick={() => choose(onReject)}><Icon name="x" />Reject</button>}
        </div>}
      </div>
      <div className="gc-request-who">
        <span className="gc-id"><span>{request.game} •&nbsp;</span><span className="gc-mobile-id">Mobile ID&nbsp;<span className="gc-copyable">{request.gameUsername}</span><CopyButton text={request.gameUsername} /></span></span>
        <small>{dayAndTime(request.createdAt)}{withRoom && <> · <em>{request.room.name}</em></>}</small>
        {request.profileMobileId && <small className="gc-other-id">⚠ Different from Player Details</small>}
        {!pending && request.rejectReason && <small>{request.rejectReason}</small>}
      </div>
      <div className="gc-request-foot">
        {pending ? <span className="gc-wait"><Icon name="pending" />{request.waitingSeconds < 60 ? 'New' : formatSupportWaiting(request.waitingSeconds)}</span> : <StatusPill status={request.status} />}
        {pending && (asking ? (
          <span className="gc-ask">
            <span>Added ${request.amount} in the game?</span>
            <button type="button" className="gc-ask-no" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
            <button type="button" className="gc-complete" disabled={busy} onClick={() => onComplete(request)}>{busy ? 'Saving…' : 'Yes'}</button>
          </span>
        ) : <button type="button" className="gc-complete" disabled={busy} onClick={() => setAsking(true)}><Icon name="check" />Mark completed</button>)}
      </div>
    </li>
  )
}

const REQUEST_TABS = [['pending', 'Pending'], ['completed', 'Completed'], ['closed', 'Cancelled']]
const loadRooms = () => requestJson(API.Rooms, 'supervisor')

function SupervisorRequests({ rooms: staff }) {
  const { rooms, reload } = staff
  const room = pickRoom(rooms, staff.asked, staff.ownRoomId)
  const [filter, setFilter] = useState('pending')
  const [search, setSearch] = useState('')
  const [asked, setAsked] = useState('')
  const [answer, setAnswer] = useState(null)
  const [limit, setLimit] = useState(STEP)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)
  const [rejecting, setRejecting] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const show = (request, reject = false) => { setRejecting(reject); setOpen(request) }

  useEffect(() => {
    const timer = window.setTimeout(() => setAsked(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  const url = room ? inRoom(`${API.Requests}?status=${filter}${asked ? `&q=${encodeURIComponent(asked)}` : ''}`, room) : null
  const wanted = useRef(url)
  wanted.current = url
  const load = useCallback(async () => {
    if (!url) return
    try {
      const data = await requestJson(url, 'supervisor')
      if (wanted.current !== url) return // another room, tab or search was chosen meanwhile
      setAnswer({ url, ...data })
      setError('')
    } catch (error_) {
      if (wanted.current === url) setError(error_.message)
    }
  }, [url])
  useEffect(() => { setLimit(STEP); setError('') }, [url])
  useEffect(() => {
    load()
    const interval = window.setInterval(() => { load(); reload() }, 30000)
    return () => window.clearInterval(interval)
  }, [load, reload])

  // Never the last room's requests under the next room's name.
  const data = answer?.url === url ? answer : null
  const onDone = () => {
    load()
    reload()
    notifyAuditLogUpdated()
    window.dispatchEvent(new Event(GAME_CREDIT_CHANGED_EVENT))
  }
  const complete = async (request) => {
    setBusyId(request.id)
    setError('')
    try {
      await requestJson(inRoom(API.Complete(request.id), request.room.id), 'supervisor', { method: 'POST' })
      onDone()
    } catch (error_) {
      setError(error_.message)
    } finally {
      setBusyId(null)
    }
  }

  const withRoom = room === 'all'
  const current = rooms.find((item) => item.id === room)
  const pending = data ? data.counts.pending : withRoom ? rooms.reduce((sum, item) => sum + item.count, 0) : current?.count
  const total = data ? (asked ? data.requests.length : Math.max(data.counts[filter], data.requests.length)) : 0
  const rows = data?.requests.slice(0, limit) || []
  const word = filter === 'closed' ? 'cancelled' : filter
  return (
    <>
      <RoomTabs rooms={rooms} value={room} onChoose={staff.choose} total={(count) => `${count} pending`} hint="Badges show pending requests" />
      {(current || withRoom) && <div className="room-name"><h2>{withRoom ? 'All rooms' : current.name}</h2>{current && <span className={`room-live${current.live ? '' : ' is-closed'}`}>{current.live ? 'Live' : 'Closed'}</span>}</div>}
      <div className="staff-segments" role="tablist">
        {REQUEST_TABS.map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={filter === value} onClick={() => setFilter(value)}>{label}{value === 'pending' && pending > 0 && <b>{pending}</b>}</button>
        ))}
      </div>
      <StaffSearch value={search} onChange={setSearch} label="Search player or Mobile ID" />
      {filter === 'pending' && <p className="gc-tip">Add credit in the game, then mark completed.</p>}
      {(error || staff.error) && <div className="status-banner error" role="alert">{error || staff.error}</div>}
      {!data && !error && !staff.error && <p className="gc-muted">Loading…</p>}
      {data && !rows.length && <p className="gc-muted">{asked ? `Nothing found for “${asked}”.` : filter === 'pending' ? 'No requests are waiting. 🎉' : 'No requests here yet.'}</p>}
      {rows.length > 0 && (filter === 'completed'
        ? <CompletedList requests={rows} withRoom={withRoom} onOpen={show} />
        : <ul className="gc-requests">{rows.map((request) => <RequestRow key={request.id} request={request} withRoom={withRoom} busy={busyId === request.id} onComplete={complete} onOpen={show} onReject={(item) => show(item, true)} />)}</ul>)}
      {rows.length > 0 && <p className="gc-showing" role="status">Showing {rows.length} of {total} {word} {total === 1 ? 'request' : 'requests'}</p>}
      {data && data.requests.length > limit && <button type="button" className="gc-secondary gc-show-more" onClick={() => setLimit(limit + STEP)}>Show more</button>}
      {open && <RequestDetails request={open} startMode={rejecting ? 'reject' : 'view'} onClose={() => setOpen(null)} onDone={onDone} />}
    </>
  )
}

// ===================== Configuration (supervisors edit, basic users view) =====================

let draftKey = 0
const toDraft = (settings) => ({
  rate: String(settings.pointsPerDollar),
  claimDay: settings.claimDay === null ? '' : String(settings.claimDay),
  options: settings.options.map((option) => ({ key: ++draftKey, amount: String(option.amount), active: option.active })),
})

function validateDraft(draft) {
  const rate = Number(draft.rate)
  if (!/^\d+$/.test(draft.rate) || rate < 1 || rate > 1000000) return '$1 must equal a whole number of points from 1 to 1,000,000.'
  if (!draft.options.length) return 'Add at least one credit amount.'
  if (draft.options.length > 20) return 'You can have up to 20 credit amounts.'
  const seen = new Set()
  for (const option of draft.options) {
    const amount = Number(option.amount)
    if (option.amount === '') return 'Enter a dollar amount in each row, or delete the empty row.'
    if (!/^\d+$/.test(option.amount) || amount < 1 || amount > 10000) return 'Each amount must be a whole dollar amount from $1 to $10,000.'
    if (seen.has(amount)) return `$${amount} is listed twice.`
    seen.add(amount)
  }
  return ''
}

function GameCreditConfig({ role, room = null }) {
  const [saved, setSaved] = useState(null)
  const [canEdit, setCanEdit] = useState(false)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [focusKey, setFocusKey] = useState(null)

  useEffect(() => {
    requestJson(inRoom(API.Config, room), role)
      .then((result) => { setSaved(result.config); setCanEdit(result.canEdit); setDraft(toDraft(result.config)) })
      .catch((error_) => setError(error_.message))
  }, [role, room])

  const savedDraft = useMemo(() => (saved ? JSON.stringify({ rate: String(saved.pointsPerDollar), claimDay: saved.claimDay === null ? '' : String(saved.claimDay), options: saved.options.map((o) => [String(o.amount), o.active]) }) : ''), [saved])
  const dirty = draft && JSON.stringify({ rate: draft.rate, claimDay: draft.claimDay, options: draft.options.map((o) => [o.amount, o.active]) }) !== savedDraft
  const problem = draft ? validateDraft(draft) : ''
  const rate = /^\d+$/.test(draft?.rate || '') ? Number(draft.rate) : 0
  // Unique amounts only: while typing, two rows can briefly hold the same amount.
  const preview = [...new Set((draft?.options || [])
    .filter((option) => option.active && /^\d+$/.test(option.amount) && Number(option.amount) > 0)
    .map((option) => Number(option.amount)))]
    .sort((a, b) => a - b)

  const update = (key, changes) => {
    setStatus('')
    setDraft((current) => ({ ...current, options: current.options.map((option) => (option.key === key ? { ...option, ...changes } : option)) }))
  }

  const save = async () => {
    if (problem) return setError(problem)
    setSaving(true)
    setError('')
    try {
      const result = await requestJson(inRoom(API.Config, room), 'supervisor', {
        method: 'PUT',
        body: JSON.stringify({ pointsPerDollar: Number(draft.rate), claimDay: draft.claimDay === '' ? null : Number(draft.claimDay), options: draft.options.map((option) => ({ amount: Number(option.amount), active: option.active })) }),
      })
      setSaved(result.config)
      setDraft(toDraft(result.config))
      setStatus('Saved. Players now see these settings.')
      notifyAuditLogUpdated()
    } catch (error_) {
      setError(error_.message)
    } finally {
      setSaving(false)
    }
  }

  if (!draft) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>

  if (!canEdit) {
    return (
      <div className="gc-config is-readonly">
        <div className="gc-lock"><Coin name="lock" size="sm" />View only. Only the master account can change Game Credit settings.</div>
        <div className="gc-rate"><TilePicture name="points" className="is-row" />$1 = <b>{formatPoints(saved.pointsPerDollar)}</b> points</div>
        <p className="gc-muted">{saved.claimDay === null ? 'Players can claim every day.' : `Players can claim every ${claimHours(saved.claimDay)}.`}</p>
        <table className="data-table gc-config-table">
          <thead><tr><th>Credit</th><th>Costs</th><th>Shown to players</th></tr></thead>
          <tbody>
            {saved.options.map((option) => (
              <tr key={option.amount}><td>${option.amount}</td><td>{formatPoints(option.points)} points</td><td>{option.active ? 'Yes' : 'No (hidden)'}</td></tr>
            ))}
          </tbody>
        </table>
        {saved.updatedBy && <p className="gc-muted gc-small">Last changed by {saved.updatedBy} · {formatDateTime(saved.updatedAt)}</p>}
      </div>
    )
  }

  return (
    <div className="gc-config">
      <div className="gc-config-main">
        <label className="gc-rate">
          <TilePicture name="points" className="is-row" />
          <span>$1 =</span>
          <input inputMode="numeric" value={draft.rate} aria-label="Points for one dollar" onChange={(event) => { setStatus(''); setDraft({ ...draft, rate: event.target.value.replace(/[^\d]/g, '') }) }} />
          <span>points</span>
        </label>
        {rate > 0 && rate !== saved.pointsPerDollar && !problem && (
          <p className="gc-rate-note">Players keep the value of their points: {formatPoints(saved.pointsPerDollar)} points become {formatPoints(rate)}, still worth $1. The points your missions give do not change by themselves, so check them in Daily Missions after saving.</p>
        )}
        <label className="gc-claim-day">
          <span><b>Claim day</b><small>{draft.claimDay === '' ? 'Players can claim any time.' : `Players can claim every ${claimHours(Number(draft.claimDay))}. You can complete their requests on any day.`}</small></span>
          <select value={draft.claimDay} onChange={(event) => { setStatus(''); setDraft({ ...draft, claimDay: event.target.value }) }}>
            <option value="">Every day</option>
            {DAY_NAMES.map((name, day) => <option key={name} value={day}>{name}</option>)}
          </select>
        </label>
        <table className="data-table gc-config-table">
          <thead><tr><th>Credit</th><th>Costs (worked out)</th><th>Shown to players</th><th /></tr></thead>
          <tbody>
            {draft.options.map((option) => (
              <tr key={option.key}>
                <td data-label="Credit">
                  <span className="gc-money"><span>$</span><input inputMode="numeric" value={option.amount} aria-label="Credit amount in dollars" autoFocus={option.key === focusKey} onChange={(event) => update(option.key, { amount: event.target.value.replace(/[^\d]/g, '') })} /></span>
                </td>
                <td data-label="Costs">{rate && /^\d+$/.test(option.amount) ? `${formatPoints(Number(option.amount) * rate)} points` : '—'}</td>
                <td data-label="Shown">
                  <label className="gc-toggle">
                    <input type="checkbox" checked={option.active} onChange={(event) => update(option.key, { active: event.target.checked })} />
                    <span aria-hidden="true" />
                    <em>{option.active ? 'Shown' : 'Hidden'}</em>
                  </label>
                </td>
                <td><button type="button" className="gc-link is-danger" onClick={() => { setStatus(''); setDraft({ ...draft, options: draft.options.filter((item) => item.key !== option.key) }) }}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className="gc-add" disabled={draft.options.length >= 20} onClick={() => {
          const key = ++draftKey
          setStatus('')
          setFocusKey(key)
          setDraft({ ...draft, options: [...draft.options, { key, amount: '', active: true }] })
        }}>+ Add a credit amount</button>

        {(error || (dirty && problem)) && <p className="gc-error" role="alert">{dirty && problem ? problem : error}</p>}
        {status && <div className="status-banner success" role="status">{status}</div>}
        <div className="gc-save">
          <span className="gc-muted gc-small">{saved.updatedBy ? `Last changed by ${saved.updatedBy} · ${formatDateTime(saved.updatedAt)}` : ''}</span>
          <div>
            {dirty && <button type="button" className="gc-secondary" onClick={() => { setDraft(toDraft(saved)); setError('') }} disabled={saving}>Undo changes</button>}
            <button type="button" className="gc-primary" onClick={save} disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        </div>
        <p className="gc-muted gc-small">Requests already sent keep their dollar amount. Every change goes into the Audit Log.</p>
      </div>

      <aside className="gc-preview" aria-label="What players will see">
        <h3>What players will see</h3>
        {preview.length === 0 && <p className="gc-muted">No amounts are shown, so players can’t ask for game credit.</p>}
        {preview.map((amount) => (
          <div key={amount} className="gc-preview-row">
            <TilePicture name="games" className="is-row" />
            <div><b>${amount} Game Credit</b><span>{rate ? `${formatPoints(amount * rate)} points` : '—'}</span></div>
          </div>
        ))}
        {draft.options.some((option) => !option.active && option.amount) && (
          <p className="gc-muted gc-small">Hidden: {draft.options.filter((option) => !option.active && option.amount).map((option) => `$${option.amount}`).join(', ')}</p>
        )}
      </aside>
    </div>
  )
}

export function SupervisorGameCreditPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const rooms = useStaffRooms('supervisor', 'game-credit', loadRooms)
  // A basic user has the settings on a page of their own (BasicGameCreditConfigPage).
  const tab = searchParams.get('tab') === 'configuration' && !onBasicPages() ? 'configuration' : 'requests'
  const configRoom = pickRoom(rooms.rooms, rooms.asked, rooms.ownRoomId, false)
  const configRoomName = rooms.rooms.find((room) => room.id === configRoom)?.name
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact gc-page-header has-role"><StaffTitle picture="claim">Game Credit</StaffTitle>{rooms.title && <span className="staff-role-pill">{rooms.title}</span>}</div>
      <p className="gc-intro">{rooms.rooms.length > 1 ? 'Manage requests by gameroom.' : 'Manage the requests of your players.'}</p>
      {!onBasicPages() && <div className="gc-tabs" role="tablist">
        {[['requests', 'Requests'], ['configuration', 'Configuration']].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-on' : ''} onClick={() => setSearchParams({ tab: value })}>{label}</button>
        ))}
      </div>}
      <section className="supervisor-audit-panel card-light gc-supervisor">
        {tab === 'requests' ? <SupervisorRequests rooms={rooms} /> : rooms.ready ? (
          <>
            <RoomTabs rooms={rooms.rooms} value={configRoom} onChoose={rooms.choose} withAll={false} />
            {configRoomName && <div className="room-name"><h2>{configRoomName}</h2></div>}
            <GameCreditConfig key={configRoom} role="supervisor" room={configRoom} />
          </>
        ) : rooms.error ? <div className="status-banner error" role="alert">{rooms.error}</div> : <p className="gc-muted">Loading…</p>}
      </section>
    </AppLayout>
  )
}

export function BasicGameCreditConfigPage() {
  return (
    <AppLayout route="basic">
      <div className="page-header compact gc-page-header"><StaffTitle picture="creditSettings">Game Credit Configuration</StaffTitle></div>
      <p className="gc-intro">How many points $1 of game credit costs, and which amounts players can choose.</p>
      <section className="supervisor-audit-panel card-light gc-supervisor">
        <GameCreditConfig role="basic" />
      </section>
    </AppLayout>
  )
}
