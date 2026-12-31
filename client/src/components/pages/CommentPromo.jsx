import { useCallback, useEffect, useState } from 'react'
import { MAX_POST_LENGTH, feedRequest, timeAgo } from '../../feedApi'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { costText, draftMinutes, draftNumbers, draftProblem, liveText, offerText, timeLeft } from '../../commentReward'
import { TIER_LIMIT, formatMoney, formatPoints, limitHint, matchesSearch } from '../../promos'
import { Icon } from '../ui/Icon'
import { TilePicture } from '../ui/PageTitle'
import { useViewOnly } from '../../viewOnly'
import { useCountdown } from '../../useCountdown'
import { Choice, PromoShell, PromoTiles, TierLine } from './PromoShell'

// Promos page: the comment reward. The supervisor writes a post and switches it on, which posts it
// to the community feed. Switching it off ends the reward; the post stays.

const ROLE = 'supervisor'
const FIELDS = [['amount', 'Reward', 3], ['spots', 'Players', 4]]
const LENGTH = [['days', 'Days', 2], ['hours', 'Hours', 2], ['minutes', 'Minutes', 2]]
const EMPTY = { body: '', amount: '5', spots: '100', days: '3', hours: '', minutes: '', noLimit: false }

export function useCommentRewards(enabled) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => feedRequest(ROLE, '/manage/rewards')
    .then((result) => { setData(result); setError('') }).catch((problem) => setError(problem.message)), [])
  useEffect(() => { if (enabled) load() }, [enabled, load])
  return { data, error, load }
}

const ABOUT = 'Give a reward to the first players who comment on your post.'

export function CommentPromo({ rewards, pointsPerDollar, onSaved, onWinners, open, onOpen }) {
  const viewOnly = useViewOnly()
  const [latest] = rewards
  const now = useCountdown(latest)
  const running = now?.state === 'open' ? now : null
  const [draft, setDraft] = useState(EMPTY)
  const [flipped, setFlipped] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const on = flipped !== Boolean(running)
  const problem = draftProblem(draft)
  const change = (changes) => { setStatus(''); setError(''); setDraft((current) => ({ ...current, ...changes })) }
  const flip = (value) => { setStatus(''); setError(''); setFlipped(value) }

  const save = async (event) => {
    event.preventDefault()
    if (!flipped || saving || (!running && problem)) return
    setSaving(true)
    setError('')
    try {
      if (running) await feedRequest(ROLE, `/manage/rewards/${running.postId}/stop`, { method: 'POST' })
      else await feedRequest(ROLE, '/posts', { method: 'POST', body: { body: draft.body.trim(), reward: draftNumbers(draft) } })
      await onSaved()
      setFlipped(false)
      if (!running) setDraft((current) => ({ ...current, body: '' }))
      setStatus(running ? 'Switched off. Your post stays in the Community feed.' : 'Switched on and posted to the Community feed. Every player has been notified.')
      notifyAuditLogUpdated()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  const state = flipped
    ? { label: running ? 'Live' : 'Hidden', tone: 'wait', line: running ? 'Still live. Press Switch off to stop it.' : 'Not posted yet. Press Switch on and post.' }
    : running ? { label: 'Live', tone: 'on', line: `ON • Ends in ${timeLeft(running.secondsLeft)}` } : { label: 'Hidden', tone: 'off', line: latest ? liveText(now) : 'OFF • Hidden from players' }

  return (
    <PromoShell id="comment" picture="chat" title="Comment Reward" about={ABOUT} state={state} open={open} onOpen={onOpen} on={on} onSwitch={(value) => flip(value !== Boolean(running))}>
      {!running && !viewOnly && <p className="pm-about">Write the post here, then switch it on: it is posted to the Community feed by itself.</p>}
      <form onSubmit={save} noValidate>
        {running ? (
          <>
            <PromoTiles tiles={[
              { icon: 'present', label: 'Reward', value: formatMoney(running.amount), note: `${formatPoints(running.amount * pointsPerDollar)} points` },
              { icon: 'users', label: 'Players', value: formatPoints(running.spots) },
              { icon: 'check', label: 'Spots Left', value: formatPoints(Math.max(0, running.spots - running.taken)) },
              { icon: 'calendar', label: 'Ends In', value: timeLeft(running.secondsLeft) },
            ]} />
            <TierLine noLimit={running.noLimit} />
            <div className="pm-post"><b>Your post</b><p>{running.body}</p></div>
          </>
        ) : !viewOnly && (
          <>
            <label className="pm-field pm-text">
              <b>Your post</b>
              <textarea rows={4} maxLength={MAX_POST_LENGTH} placeholder="Example: What is your favorite game? Tell us in the comments!" value={draft.body} onChange={(event) => change({ body: event.target.value })} />
            </label>
            <div className="pm-fields is-pair">
              {FIELDS.map(([key, label, max]) => (
                <label className="pm-field" key={key}>
                  <b>{label}</b>
                  <span className="gc-money">{key === 'amount' && <span>$</span>}<input inputMode="numeric" value={draft[key]} onChange={(event) => change({ [key]: event.target.value.replace(/\D/g, '').slice(0, max) })} /></span>
                  {key === 'amount' && Number(draft.amount) > 0 && <small>{formatPoints(draft.amount * pointsPerDollar)} points</small>}
                </label>
              ))}
            </div>
            <fieldset className="pm-length">
              <legend>How long it runs</legend>
              <div className="pm-fields is-three">
                {LENGTH.map(([key, label, max]) => (
                  <label className="pm-field" key={key}>
                    <span className="gc-money"><input inputMode="numeric" placeholder="0" value={draft[key]} onChange={(event) => change({ [key]: event.target.value.replace(/\D/g, '').slice(0, max) })} /></span>
                    <small>{label}</small>
                  </label>
                ))}
              </div>
            </fieldset>
            <Choice label="Tier limit" options={TIER_LIMIT} value={draft.noLimit} onChange={(noLimit) => change({ noLimit })} hint={limitHint(draft.noLimit)} />
            {!draftProblem({ ...draft, body: 'x' }) && <p className="pm-cost">Players see: {offerText(draftNumbers(draft))}, ends in {timeLeft(draftMinutes(draft) * 60)}<br />{costText(draft, pointsPerDollar)}</p>}
          </>
        )}
        {status && <div className="status-banner success" role="status">{status}</div>}
        {error && <p className="gc-error" role="alert">{error}</p>}
        <div className="pm-buttons">
          {!running && !viewOnly && <button type="button" className="is-main" disabled={flipped} onClick={() => flip(true)}><Icon name="send" /> Switch On and Post</button>}
          <button type="button" className="is-wide" disabled={!latest} onClick={() => onWinners(latest.postId)}><Icon name="chart" /> View Entries ({latest ? `${formatPoints(latest.taken)}/${formatPoints(latest.spots)}` : 0})</button>
        </div>
        {flipped && (
          <div className="pm-confirm">
            <p>{running ? 'New comments will no longer get the reward. Players keep what they already won, and your post stays.' : 'Your post goes to the Community feed and every player gets a notification. The reward cannot be changed after that.'}</p>
            {!running && problem && <p className="gc-error" role="alert">{problem}</p>}
            <div>
              <button type="submit" className="gc-primary" disabled={saving || Boolean(!running && problem)}>{saving ? 'Saving…' : running ? 'Switch off' : 'Switch on and post'}</button>
              <button type="button" className="gc-secondary" disabled={saving} onClick={() => flip(false)}>Cancel</button>
            </div>
          </div>
        )}
        {latest && <p className="gc-muted gc-small">{latest.stoppedBy ? `Switched off by ${latest.stoppedBy}` : `Switched on by ${latest.startedBy}, ${timeAgo(latest.secondsAgo)}`}</p>}
      </form>
    </PromoShell>
  )
}

export function CommentWinners({ postId, rewards, onChoose, onChanged }) {
  const viewOnly = useViewOnly()
  const [winners, setWinners] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [confirming, setConfirming] = useState(null)
  const [busy, setBusy] = useState(false)
  const reward = rewards.find((item) => item.postId === postId)
  const load = useCallback(() => feedRequest(ROLE, `/manage/rewards/${postId}`)
    .then((data) => { setWinners(data.winners); setError('') }).catch((problem) => setError(problem.message)), [postId])
  useEffect(() => {
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, 30000)
    return () => clearInterval(timer)
  }, [load])

  const act = async (id, action) => {
    setBusy(true)
    try {
      await feedRequest(ROLE, `/manage/rewards/winners/${id}/${action}`, { method: 'POST' })
      notifyAuditLogUpdated()
      await Promise.all([load(), onChanged()])
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
      setConfirming(null)
    }
  }

  const back = <button type="button" className="gc-link pm-back" onClick={() => onChoose(null)}>← Back to promos</button>
  if (!reward) return <section className="supervisor-audit-panel card-light gc-supervisor">{back}<p className="gc-muted">This reward was not found.</p></section>
  const given = (winners || []).filter((winner) => !winner.takenBack)
  const shown = (winners || []).filter((winner) => matchesSearch(winner, search))
  return (
    <section className="supervisor-audit-panel card-light gc-supervisor">
      {back}
      <div className="pm-head">
        <TilePicture name="chat" className="is-row" />
        <div><h2>{offerText(reward)}</h2><p>{liveText(reward)}</p></div>
      </div>
      {rewards.length > 1 && (
        <div className="pm-pickers"><label>Post<select value={postId} onChange={(event) => { setWinners(null); onChoose(Number(event.target.value)) }}>
          {rewards.map((item) => <option key={item.postId} value={item.postId}>{item.body.length > 40 ? `${item.body.slice(0, 38)}…` : item.body}{item.state === 'open' ? ' (on now)' : ''}</option>)}
        </select></label></div>
      )}
      <div className="pm-sum">
        <span><b>{formatPoints(reward.taken)}</b> of {formatPoints(reward.spots)} spots taken</span>
        <span>Given: <b>{formatMoney(given.length * reward.amount)}</b> ({formatPoints(given.reduce((sum, winner) => sum + winner.points, 0))} points)</span>
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      <input type="search" className="pm-search" placeholder="Search name or phone" aria-label="Search name or phone" value={search} onChange={(event) => setSearch(event.target.value)} />
      {!winners ? <p className="gc-muted">Loading…</p> : !shown.length ? <p className="gc-muted">{search ? 'Nobody found.' : 'No winners yet. A player shows here as soon as they comment.'}</p> : (
        <table className="data-table gc-table pm-table pm-comments">
          <thead><tr><th>Place</th><th>Player</th><th>Comment</th><th>Result</th><th /></tr></thead>
          <tbody>
            {shown.map((winner) => (
              <tr key={winner.id}>
                <td data-label="Place" className="pm-place"><b>{winner.place ?? '–'}</b></td>
                <td data-label="Player"><b>{winner.name}</b><small>{winner.phone}</small></td>
                <td data-label="Comment"><span>{winner.comment}</span><small>{timeAgo(winner.secondsAgo)}{winner.commentDeleted ? ' · deleted' : ''}</small></td>
                <td data-label="Result">
                  <span className={`gc-pill is-${winner.takenBack ? 'pending' : 'completed'}`}>{winner.takenBack ? 'Taken back' : `+${formatPoints(winner.points)} points`}</span>
                  {winner.decidedBy && <small>By {winner.decidedBy}</small>}
                </td>
                <td className="gc-view-cell">
                  {!viewOnly && <span className="pm-row-actions">
                    {winner.takenBack && <button type="button" className="gc-btn" disabled={busy} onClick={() => act(winner.id, 'restore')}>Give back</button>}
                    {!winner.takenBack && confirming !== winner.id && <button type="button" className="gc-btn" disabled={busy} onClick={() => setConfirming(winner.id)}>Take back</button>}
                    {!winner.takenBack && confirming === winner.id && (
                      <>
                        <button type="button" className="gc-btn is-no" disabled={busy} onClick={() => act(winner.id, 'remove')}>Yes, and remove the comment</button>
                        <button type="button" className="gc-btn" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
                      </>
                    )}
                  </span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
