import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { useRefreshes } from '../../live'
import { staffToken } from '../../staffRole'
import { long, REQUESTS, when } from '../../strikeTimes'
import { Icon } from './Icon'
import { RoomTabs } from './RoomTabs'

// For a grandmaster, on the Chat Strikes page: every request that waited 10 minutes for a supervisor, and how
// fast each kind is done. The rules are in server/supervisorStrikes.js; the styles are the page's.
async function ask(path = '', method = 'GET') {
  const response = await fetch(`${config.REST_API.SupervisorStrikes}${path}`, { method, cache: 'no-store', headers: { Authorization: `Bearer ${staffToken()}` } })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const kindsOf = (person) => Object.entries(person.kinds).map(([kind, number]) => `${REQUESTS[kind]?.name || kind} ${number}`).join(' · ')

export function RequestStrikes({ ranges }) {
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
      <RoomTabs rooms={data.rooms} value={room} withAll={false} onChoose={(id) => { setRoom(id === room ? 'all' : id); setPerson(null) }} />
      <div className="st-ranges" role="group" aria-label="Period">
        {ranges.map(([value, label]) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      <section className="supervisor-audit-panel card-light gc-supervisor pm-card">
        <h2>How fast requests are done</h2>
        <ul className="st-kinds">{data.kinds.map((row) => (
          <li key={row.kind}>
            <small>{REQUESTS[row.kind].name}</small>
            <b>{row.averageSeconds === null ? '–' : long(row.averageSeconds)}</b>
            <small>{row.total === 0 ? 'None yet' : `${row.total} done · ${row.onTimePercent}% in time`}</small>
          </li>
        ))}</ul>
      </section>
      <section className="supervisor-audit-panel card-light gc-supervisor pm-card">
        <h2>Your supervisors</h2>
        <p className="st-note">A strike means a request waited {data.minutes} minutes while the supervisor had Play4Perks open.</p>
        {data.team.length === 0 ? <p className="gc-muted">No supervisors yet.</p> : (
          <ul className="st-team">{data.team.map((row) => (
            <li key={row.id}>
              <button type="button" className="st-person st-boss" aria-pressed={person?.id === row.id} onClick={() => setPerson(person?.id === row.id ? null : row)}>
                <span className="st-name"><b>{row.name}</b>{row.strikes > 0 && <small>{kindsOf(row)}</small>}</span>
                <span className={`st-strikes${row.strikes ? ' has-some' : ''}`}><b>{row.strikes}</b><small>{row.strikes === 1 ? 'strike' : 'strikes'}</small></span>
              </button>
            </li>
          ))}</ul>
        )}
        {data.nobodyOnline > 0 && <p className="st-alone"><Icon name="clock" /><span><b>{data.nobodyOnline}</b> {data.nobodyOnline === 1 ? 'request' : 'requests'} waited {data.minutes} minutes while no supervisor was online.</span></p>}
      </section>
      <section className="supervisor-audit-panel card-light gc-supervisor pm-card mm-sent">
        <div className="st-head"><h2>{person ? `Strikes of ${person.name}` : 'All strikes'}</h2>{person && <button type="button" className="st-small" onClick={() => setPerson(null)}>Show all</button>}</div>
        {strikes.length === 0 ? <p className="gc-muted">No strikes in this time.</p> : (
          <ul>{strikes.map((strike) => (
            <li key={strike.id} className={`st-strike${strike.removedBy ? ' is-removed' : ''}`}>
              <div>
                <strong>{strike.nobody ? 'Nobody online' : strike.staff}</strong>
                <p>{REQUESTS[strike.kind]?.name}{strike.askedBy ? ` by ${strike.askedBy}` : ''}</p>
                <small>{strike.room} · {when(strike.askedAt)} · Player: {strike.player || 'Unknown'}</small>
                <small>{strike.waitedSeconds === null ? 'Not done yet' : `Done after ${long(strike.waitedSeconds)}`}{strike.removedBy ? ` · Removed by ${strike.removedBy}` : ''}</small>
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
