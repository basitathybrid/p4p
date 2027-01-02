import { useCallback, useEffect, useState } from 'react'
import { useMasterAccess } from '../../bannerAccess'
import config from '../../config'
import { useRefreshes } from '../../live'
import { useRoomFeatures } from '../../roomFeatures'
import { staffToken } from '../../staffRole'
import { long, when } from '../../strikeTimes'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import { RequestStrikes } from '../ui/RequestStrikes'
import { RoomTabs } from '../ui/RoomTabs'
import './GameCredit.css'
import './Promos.css'
import './SupervisorMessages.css'
import './SupervisorStrikes.css'

// Chat Strikes: how fast each basic user (VA) answers players, and every time a player waited 5 minutes.
// For the room's master account; a grandmaster reads every room's, and has the supervisors' strikes next to them
// (RequestStrikes.jsx). The rules are in server/chatStrikes.js.
const API = `${config.REST_API.Support.Base}/strikes`
const RANGES = [[1, '24 hours'], [7, '7 days'], [30, '30 days']]

async function ask(path = '', method = 'GET') {
  const response = await fetch(`${API}${path}`, { method, cache: 'no-store', headers: { Authorization: `Bearer ${staffToken()}` } })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const words = (strike) => strike.body?.trim() || (strike.fileType ? (strike.fileType.startsWith('image/') ? 'Photo' : strike.fileType.startsWith('video/') ? 'Video' : 'File') : '')

function Person({ person, owner, open, onOpen }) {
  return (
    <li>
      <button type="button" className="st-person" aria-pressed={open} onClick={onOpen}>
        <span className="st-name"><b>{person.name}</b>{owner && <small>{person.room}</small>}</span>
        <span className={`st-strikes${person.strikes ? ' has-some' : ''}`}><b>{person.strikes}</b><small>{person.strikes === 1 ? 'strike' : 'strikes'}</small></span>
        <span><b>{person.averageSeconds === null ? '–' : long(person.averageSeconds)}</b><small>average reply</small></span>
        <span><b>{person.answers}</b><small>{person.answers === 1 ? 'reply' : 'replies'}{person.onTimePercent === null ? '' : ` · ${person.onTimePercent}% in time`}</small></span>
      </button>
    </li>
  )
}

function Strikes() {
  const [days, setDays] = useState(7)
  const [room, setRoom] = useState('all')
  const [person, setPerson] = useState(null)
  const [data, setData] = useState(null)
  const [older, setOlder] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)
  const refreshes = useRefreshes()
  const query = `?${new URLSearchParams({ days, ...(room === 'all' ? {} : { only: room }), ...(person ? { person: person.id } : {}) })}`
  const load = useCallback(() => {
    let gone = false
    ask(query).then((result) => { if (!gone) { setData(result); setOlder(null); setError('') } }).catch((problem) => { if (!gone) setError(problem.message) })
    return () => { gone = true }
  }, [query])
  useEffect(() => load(), [load, refreshes])

  if (!data) return error ? <div className="status-banner error" role="alert">{error}</div> : <p className="gc-muted">Loading…</p>
  const strikes = [...data.strikes, ...(older?.strikes || [])]
  const hasMore = older ? older.hasMore : data.hasMore
  async function more() {
    try {
      const next = await ask(`${query}&before=${strikes.at(-1).id}`)
      setOlder({ strikes: [...(older?.strikes || []), ...next.strikes], hasMore: next.hasMore })
    } catch (problem) { setError(problem.message) }
  }
  async function change(strike) {
    setBusy(strike.id)
    try {
      await ask(`/${strike.id}`, strike.removedBy ? 'POST' : 'DELETE')
      load()
    } catch (problem) { setError(problem.message) } finally { setBusy(null) }
  }

  return (
    <>
      {data.owner && <RoomTabs rooms={data.rooms} value={room} withAll={false} onChoose={(id) => { setRoom(id === room ? 'all' : id); setPerson(null) }} />}
      <div className="st-ranges" role="group" aria-label="Period">
        {RANGES.map(([value, label]) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      <section className="supervisor-audit-panel card-light gc-supervisor pm-card">
        <h2>Your VAs</h2>
        <p className="st-note">A strike means a player waited {data.minutes} minutes while the VA had the messenger open.</p>
        {data.team.length === 0 ? <p className="gc-muted">No VAs yet.</p> : (
          <ul className="st-team">{data.team.map((row) => <Person key={row.id} person={row} owner={data.owner && room === 'all'} open={person?.id === row.id} onOpen={() => setPerson(person?.id === row.id ? null : row)} />)}</ul>
        )}
        {data.nobodyOnline > 0 && <p className="st-alone"><Icon name="clock" /><span><b>{data.nobodyOnline}</b> {data.nobodyOnline === 1 ? 'player' : 'players'} waited {data.minutes} minutes while no VA was online.</span></p>}
      </section>
      <section className="supervisor-audit-panel card-light gc-supervisor pm-card mm-sent">
        <div className="st-head"><h2>{person ? `Strikes of ${person.name}` : 'All strikes'}</h2>{person && <button type="button" className="st-small" onClick={() => setPerson(null)}>Show all</button>}</div>
        {strikes.length === 0 ? <p className="gc-muted">No strikes in this time.</p> : (
          <ul>{strikes.map((strike) => (
            <li key={strike.id} className={`st-strike${strike.removedBy ? ' is-removed' : ''}`}>
              <div>
                <strong>{strike.nobody ? 'Nobody online' : strike.staff}</strong>
                <small>{data.owner ? `${strike.room} · ` : ''}{when(strike.askedAt)} · Player: {strike.player || 'Unknown'}</small>
                {words(strike) && <p>“{words(strike)}”</p>}
                <small>{strike.waitedSeconds === null ? 'Not answered yet' : `Answered after ${long(strike.waitedSeconds)}`}{strike.removedBy ? ` · Removed by ${strike.removedBy}` : ''}</small>
              </div>
              {!strike.nobody && <button type="button" className="st-small" disabled={busy === strike.id} onClick={() => change(strike)}>{strike.removedBy ? 'Put back' : 'Remove'}</button>}
            </li>
          ))}</ul>
        )}
        {hasMore && <div className="pm-actions"><button type="button" className="gc-primary" onClick={more}>Show older</button></div>}
      </section>
    </>
  )
}

export function SupervisorStrikesPage() {
  const isMaster = useMasterAccess()
  const { platformOwner } = useRoomFeatures('supervisor')
  const [tab, setTab] = useState('vas')
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="strikes">Chat Strikes</StaffTitle></div>
      {isMaster === false
        ? <p className="staff-view-only-note"><Icon name="lock" /> Only the master account can see the strikes.</p>
        : isMaster && (
          <div className="st-page">
            {platformOwner && (
              <div className="st-ranges st-who" role="group" aria-label="Whose strikes">
                <button type="button" aria-pressed={tab === 'vas'} onClick={() => setTab('vas')}>VAs</button>
                <button type="button" aria-pressed={tab === 'supervisors'} onClick={() => setTab('supervisors')}>Supervisors</button>
              </div>
            )}
            {platformOwner && tab === 'supervisors' ? <RequestStrikes ranges={RANGES} /> : <Strikes />}
          </div>
        )}
    </AppLayout>
  )
}
