import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import config from '../../config'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { formatMoney } from '../../promos'
import { showPhone } from '../../signupProblems'
import { formatDateTime, requestJson } from '../pages/GameCredit'

const API = config.REST_API.InternetNumbers

function Player({ player, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const keep = async (kept) => {
    setBusy(true)
    setError('')
    try {
      await requestJson(API.One(player.phone), 'supervisor', { method: 'PUT', body: JSON.stringify({ kept }) })
      onChanged()
    } catch (problem) {
      setError(problem.message)
    }
    setBusy(false)
  }
  return (
    <article className="sp-person">
      <div className="sp-who"><b>{player.name || 'No name'}</b><span>{showPhone(player.phone)}</span></div>
      <p className="sp-facts"><b>{player.service}</b> · {player.tier} · {formatMoney(player.loaded)} loaded<small>Signed up {formatDateTime(player.joinedAt)}{player.status === 'pending_review' ? ' · waiting for approval' : ''}{player.kept ? ` · kept by ${player.keptBy}` : ''}</small></p>
      <div className="sp-buttons">
        <Link className="gc-btn" to="/supervisor/customers" state={{ phone: player.phone }}>Open player</Link>
        <button type="button" className={`gc-btn${player.kept ? '' : ' is-ok'}`} disabled={busy} onClick={() => keep(!player.kept)}>{busy ? 'Saving…' : player.kept ? 'Decide again' : 'Keep player'}</button>
      </div>
      {error && <p className="gc-error" role="alert">{error}</p>}
    </article>
  )
}

// Players who signed up with a Google Voice or TextNow number before those were refused
// (server/internetNumbers.js). Only the master account sees them, and decides.
export function InternetNumbers() {
  const isMaster = useIsMasterSupervisor()
  const [players, setPlayers] = useState(null)
  const [showKept, setShowKept] = useState(false)
  const section = useRef(null)
  const { hash } = useLocation()
  const load = useCallback(() => requestJson(API.List, 'supervisor').then((data) => setPlayers(data.players)).catch(() => {}), [])
  useEffect(() => { if (isMaster) load() }, [isMaster, load])
  const loaded = Boolean(players?.length)
  useEffect(() => { if (loaded && hash === '#internet-numbers') section.current?.scrollIntoView({ block: 'start' }) }, [loaded, hash])

  if (!isMaster || !loaded) return null
  const waiting = players.filter((player) => !player.kept)
  const kept = players.filter((player) => player.kept)
  const shown = showKept ? kept : waiting
  return (
    <section ref={section} id="internet-numbers" className="supervisor-audit-panel card-light gc-supervisor sp-internet" aria-labelledby="internet-numbers-title">
      <h2 id="internet-numbers-title">Internet phone numbers</h2>
      <p>These players use a number like Google Voice or TextNow. New sign-ups with one are refused now. Nothing changes for these players until you decide: keep them, or open the player to reject or delete them.</p>
      <div className="gc-filters" role="tablist">
        {[[false, 'To decide', waiting], [true, 'Kept', kept]].map(([value, label, list]) => (
          <button key={label} type="button" role="tab" aria-selected={showKept === value} className={showKept === value ? 'is-on' : ''} onClick={() => setShowKept(value)}>{label} ({list.length})</button>
        ))}
      </div>
      {shown.length ? <div className="sp-list">{shown.map((player) => <Player key={`${player.phone}-${player.kept}`} player={player} onChanged={load} />)}</div> : <p className="gc-muted">{showKept ? 'Nobody here yet.' : 'You have decided about everyone.'}</p>}
    </section>
  )
}
