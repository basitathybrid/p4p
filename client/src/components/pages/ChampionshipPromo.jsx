import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { contestDays, contestLine, contestProblem, referralLabel, shortDay } from '../../championship'
import { formatPoints, matchesSearch } from '../../promos'
import { Icon } from '../ui/Icon'
import { OFF_FIRST, PromoShell, PromoTiles } from './PromoShell'

// Promos page: the Referral Championship. Its card (days, numbers, on and off) and the leaderboard
// where staff check the referrals, take one out and announce the winner.

const API = config.REST_API.Championship

async function request(url, method = 'GET', body) {
  const response = await fetch(url, {
    cache: 'no-store', method, body: body && JSON.stringify(body),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${localStorage.getItem('p4p_supervisor_token')}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

// The contest as the staff see it. `contest` is null where the game room cannot hold one.
export function useChampionship() {
  const [contest, setContest] = useState(null)
  const load = useCallback(() => request(API.Manage).then((data) => setContest(data.contest)).catch(() => {}), [])
  useEffect(() => { load() }, [load])
  const send = useCallback(async (url, method, body) => {
    const data = await request(url, method, body)
    setContest(data.contest)
    notifyAuditLogUpdated()
  }, [])
  return { contest, load, send }
}

const ABOUT = 'The player with the most qualified referrals wins a Smart TV.'
const toDraft = ({ rules }) => ({ start: rules.start, end: rules.end, loginDays: String(rules.loginDays), minReferrals: String(rules.minReferrals) })
const fromDraft = (draft) => ({ ...draft, loginDays: Number(draft.loginDays), minReferrals: Number(draft.minReferrals) })

export function ChampionshipPromo({ contest, send, open, onOpen, edit, onBoard, onRemoved }) {
  const [draft, setDraft] = useState(() => toDraft(contest))
  const [editing, setEditing] = useState(Boolean(edit))
  const [asked, setAsked] = useState(edit)
  const [flipped, setFlipped] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  if (edit !== asked) { setAsked(edit); if (edit) setEditing(true) }
  const { enabled, rules, state } = contest
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
  const on = flipped !== enabled
  const problem = contestProblem(draft, on ? today : '')
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(contest))
  const fixed = enabled && state === 'on'
  const change = (changes) => { setStatus(''); setError(''); setDraft((current) => ({ ...current, ...changes })) }
  const run = async (work) => {
    setSaving(true)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }
  const save = (event) => {
    event.preventDefault()
    if (saving || problem || (!dirty && !flipped)) return
    run(async () => {
      await send(API.Save, 'PUT', { ...fromDraft(draft), enabled: on })
      setStatus(!flipped ? 'Saved.' : on ? 'Switched on. Players can see it now.' : 'Switched off. Players no longer see it.')
      setFlipped(false)
      setEditing(false)
    })
  }
  const takeOff = async () => { await send(API.Remove, 'POST'); setRemoving(false); setFlipped(false); onRemoved() }
  const remove = () => run(takeOff)

  const card = flipped
    ? { label: enabled ? 'Live' : 'Hidden', tone: 'wait', line: enabled ? 'Still live. Press Switch off to stop it.' : 'Not live yet. Press Switch on to start it.' }
    : enabled ? { label: 'Live', tone: 'on', line: `ON • ${contestLine(contest)}` } : { label: 'Hidden', tone: 'off', line: 'OFF • Hidden from players' }
  const field = (key, label, props) => (
    <label className="pm-field"><b>{label}</b><span className="gc-money"><input value={draft[key]} disabled={fixed} onChange={(event) => change({ [key]: props?.type ? event.target.value : event.target.value.replace(/\D/g, '').slice(0, 4) })} {...(props || { inputMode: 'numeric' })} /></span></label>
  )

  return (
    <PromoShell id="championship" picture="trophy" title="Referral Championship" about={ABOUT} state={card} open={open} onOpen={onOpen} on={on} onSwitch={(value) => { setStatus(''); setError(''); setRemoving(false); setFlipped(value !== enabled) }} live={enabled} onRemove={takeOff}>
      <form onSubmit={save} noValidate>
        {flipped && (
          <div className="pm-confirm">
            <p>{enabled ? 'Players will stop seeing the contest. Their referrals are kept.' : `Players see it at once and get a notification. It runs from ${shortDay(draft.start || rules.start)} to ${shortDay(draft.end || rules.end)}, US Eastern time. Once it has started, its rules can no longer change.`}</p>
            {problem && <p className="gc-error" role="alert">{problem}</p>}
            <div>
              <button type="submit" className="gc-primary" disabled={saving || Boolean(problem)}>{saving ? 'Saving…' : enabled ? 'Switch off' : 'Switch on'}</button>
              <button type="button" className="gc-secondary" disabled={saving} onClick={() => setFlipped(false)}>Cancel</button>
            </div>
          </div>
        )}
        {!editing ? (
          <>
            <PromoTiles tiles={[
              { icon: 'calendar', label: 'Dates', value: `${shortDay(rules.start)} – ${shortDay(rules.end)}`, note: `${contestDays(rules)} days` },
              { icon: 'users', label: 'To Win', value: formatPoints(rules.minReferrals), note: 'or more' },
              { icon: 'check', label: 'Sign Ins', value: formatPoints(rules.loginDays), note: 'days' },
              { icon: 'trophy', label: 'Players', value: formatPoints(contest.players.length) },
            ]} />
            <div className="pm-buttons">
              <button type="button" onClick={() => { setStatus(''); setRemoving(false); setEditing(true) }}><Icon name="edit" /> Edit</button>
              <button type="button" className="is-wide" onClick={onBoard}><Icon name="trophy" /> View Leaderboard</button>
              <button type="button" className="is-red" onClick={() => { setStatus(''); setRemoving(true) }}><Icon name="trash" /> Remove</button>
            </div>
            {removing && enabled && <p className="pm-note" role="alert">{OFF_FIRST}</p>}
            {removing && !enabled && (
              <div className="pm-confirm is-red" role="alert">
                <p><b>Remove Referral Championship?</b> It leaves this list. The referrals are kept. You can add it again at any time.</p>
                <div>
                  <button type="button" className="gc-btn is-no" disabled={saving} onClick={remove}>{saving ? 'Removing…' : 'Yes, remove'}</button>
                  <button type="button" className="gc-btn" disabled={saving} onClick={() => setRemoving(false)}>Cancel</button>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            {fixed && <p className="pm-about">The contest has started, so its rules can no longer change.</p>}
            <div className="pm-fields">
              {field('start', 'First day', { type: 'date' })}
              {field('end', 'Last day', { type: 'date' })}
              {field('minReferrals', 'Least referrals to win')}
              {field('loginDays', 'Days a friend signs in')}
            </div>
            <p className="pm-cost">The official rules that players read use these days and numbers.</p>
            {!flipped && problem && <p className="gc-error" role="alert">{problem}</p>}
            <div className="pm-actions">
              {!flipped && !fixed && <button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : 'Save changes'}</button>}
              <button type="button" className="gc-secondary" disabled={saving} onClick={() => { change(toDraft(contest)); setEditing(false) }}>{dirty ? 'Cancel' : 'Close'}</button>
            </div>
          </>
        )}
        {status && <div className="status-banner success" role="status">{status}</div>}
        {error && <p className="gc-error" role="alert">{error}</p>}
      </form>
    </PromoShell>
  )
}

export function ChampionshipBoard({ contest, load, send, onClose }) {
  const [open, setOpen] = useState(null)
  const [search, setSearch] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) load() }, 30000)
    return () => clearInterval(timer)
  }, [load])
  const { rules, players, winner } = contest
  const act = async (url, method, body) => {
    setBusy(true)
    setError('')
    try {
      await send(url, method, body)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
      setAsking(false)
    }
  }
  const put = (phone, referralId, out) => act(API.Exclusions, 'PUT', { phone, referralId, out })
  const first = players[0]
  const ready = contest.enabled && contest.state === 'over' && !winner
  const canWin = first?.rank && first.qualified >= rules.minReferrals
  const shown = players.filter((player) => matchesSearch(player, search))

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor ch-board">
      <button type="button" className="gc-link" onClick={onClose}>← All promos</button>
      <h2>Referral Championship</h2>
      <p className="gc-muted gc-small">{shortDay(rules.start)} – {shortDay(rules.end)} · {contestLine(contest)} · A friend counts when they are new, approved by you and signed in on {rules.loginDays} days. At least {rules.minReferrals} to win.</p>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {winner && <div className="status-banner success">🏆 Winner: {winner.name}, {winner.qualified} qualified referrals</div>}
      {ready && (
        <div className="pm-confirm">
          <p>{canWin ? <>The contest is over. Check the friends of <b>{first.name}</b> first, then announce the winner. {asking && 'The player is told at once, every player sees the result, and it cannot be undone.'}</> : `The contest is over and nobody reached ${rules.minReferrals} qualified referrals, so by the official rules no prize is given.`}</p>
          {canWin && <div>
            <button type="button" className="gc-primary" disabled={busy} onClick={() => (asking ? act(API.Winner, 'POST', { phone: first.phone }) : setAsking(true))}>{asking ? `Yes, ${first.name} won` : 'Announce the winner'}</button>
            {asking && <button type="button" className="gc-secondary" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>}
          </div>}
        </div>
      )}
      <input type="search" className="pm-search" placeholder="Search name or phone" aria-label="Search name or phone" value={search} onChange={(event) => setSearch(event.target.value)} />
      {!shown.length && <p className="gc-muted">{search ? 'Nobody found.' : 'No referrals yet. A friend shows here as soon as they sign up with a player’s link in the contest days.'}</p>}
      <ol>
        {shown.map((player) => (
          <li key={player.phone} className={player.out ? 'is-out' : undefined}>
            <button type="button" className="ch-row" aria-expanded={open === player.phone} onClick={() => setOpen(open === player.phone ? null : player.phone)}>
              <i>{player.rank || '–'}</i>
              <span><b>{player.name}</b><small>{player.phone}{player.out && ' · Taken out'}</small></span>
              <span className="ch-count"><b>{player.qualified}</b><small>{player.pending} pending</small></span>
              <Icon name="chevron-down" />
            </button>
            {open === player.phone && (
              <div className="ch-friends">
                <ul>
                  {player.referrals.map((friend) => {
                    const { label, tone } = referralLabel(friend, rules)
                    return (
                      <li key={friend.id}>
                        <span><b>{friend.name}</b><small>{friend.phone}</small></span>
                        <em className={`gc-pill is-${tone}`}>{label}</em>
                        {!winner && friend.stage !== 'blocked' && <button type="button" className="gc-btn" disabled={busy} onClick={() => put(player.phone, friend.id, friend.stage !== 'removed')}>{friend.stage === 'removed' ? 'Put back' : 'Take out'}</button>}
                      </li>
                    )
                  })}
                </ul>
                {!winner && <button type="button" className={`gc-btn ${player.out ? '' : 'is-no'}`} disabled={busy} onClick={() => put(player.phone, 0, !player.out)}>{player.out ? 'Put this player back' : 'Take this player out of the contest'}</button>}
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
