import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import config from '../../config'
import { useRefreshes } from '../../live'
import { openOwnerRoom, useOwnerRooms } from '../../ownerRooms'
import { formatMoney, formatPoints } from '../../promos'
import { useRoomFeatures } from '../../roomFeatures'
import { useStaffRemembered } from '../../staffMemory'
import { findDoubles } from '../../doubleAccounts'
import { AppLayout } from '../layout/AppLayout'
import { AssignRoom } from '../ui/AssignRoom'
import { StaffTitle } from '../ui/PageTitle'
import { StaffSearch } from '../ui/StaffSearch'
import { formatPhone } from '../ui/SupervisorCustomerDirectory'
import { requestJson } from './GameCredit'
import './GameCredit.css'
import './SupervisorDoubles.css'

const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

function Room({ room, opening, onOpen }) {
  return (
    <li>
      <div className="dbl-room-head">
        <b>{room.name}</b>
        <span className={`dbl-tier is-${room.tier.toLowerCase()}`}>{room.waiting ? 'Waiting for approval' : room.tier}</span>
      </div>
      <dl>
        <div className="is-points"><dt>Points</dt><dd>{formatPoints(room.points)} <small>{formatMoney(room.worth)}</small></dd></div>
        <div><dt>Last load</dt><dd>{room.lastLoad ? day(room.lastLoad) : 'Never'}</dd></div>
        <div><dt>Mobile ID</dt><dd>{room.mobileId || 'None'}</dd></div>
        <div><dt>Player ID</dt><dd>{room.playerId || 'None'}</dd></div>
      </dl>
      {room.held > 0 && <p className="dbl-held">A claim of {formatPoints(room.held)} points is waiting here. Finish it first.</p>}
      <button type="button" className="gc-btn" disabled={Boolean(opening)} onClick={onOpen}>{opening === room.id ? 'Opening…' : 'Open player here'}</button>
    </li>
  )
}

function Player({ player, opening, onOpen, onDone }) {
  return (
    <article className="dbl-player">
      <h2>{player.name} <small>{formatPhone(player.phone)}</small></h2>
      <ul>{player.rooms.map((room) => <Room key={room.id} room={room} opening={opening} onOpen={() => onOpen(player, room)} />)}</ul>
      <AssignRoom phone={player.phone} name={player.name} className="ap-open dbl-assign" onDone={onDone} />
    </article>
  )
}

// Only the grandmaster: players whose phone number is in more than one game room, to merge by hand.
export function SupervisorDoublesPage() {
  const { platformOwner } = useRoomFeatures('supervisor')
  const { currentId } = useOwnerRooms(platformOwner === true)
  const [players, setPlayers] = useStaffRemembered('supervisor', 'double-accounts')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [opening, setOpening] = useState(null)
  const refreshes = useRefreshes()
  const navigate = useNavigate()
  const load = useCallback(() => requestJson(config.REST_API.DoubleAccounts, 'supervisor', { cache: 'no-store' })
    .then((data) => { setPlayers(data.players); setError('') }).catch((problem) => setError(problem.message)), [setPlayers])
  useEffect(() => { if (platformOwner) load() }, [load, platformOwner, refreshes])

  const open = async (player, room) => {
    if (room.id === currentId) { navigate('/supervisor/customers', { state: { phone: player.phone } }); return }
    setOpening({ phone: player.phone, id: room.id })
    try {
      await openOwnerRoom(room.id, { path: '/supervisor/customers', state: { phone: player.phone } })
    } catch (problem) {
      setError(problem.message)
      setOpening(null)
    }
  }

  const shown = players ? findDoubles(players, search) : []
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="players">Double Accounts</StaffTitle></div>
      {platformOwner === false && <p className="gc-muted">Only the grandmaster can open this page.</p>}
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {platformOwner !== false && !players && !error && <p className="gc-muted">Loading…</p>}
      {players && platformOwner && (
        <div className="dbl-page">
          <p className="dbl-intro">
            {players.length
              ? <><b>{players.length} {players.length === 1 ? 'player is' : 'players are'}</b> in more than one game room with the same phone number. That is fine: points and tier are separate in each game room. Use this page only if you want to move a player.</>
              : 'No phone number is in more than one game room. Nothing to do here.'}
          </p>
          {players.length > 0 && (
            <>
              <details className="dbl-how">
                <summary>How to move a player into one game room</summary>
                <ol>
                  <li>Tap <b>Assign game room</b> under the player and choose the room they keep.</li>
                  <li>Their points and the higher tier move there by themselves.</li>
                  <li>Then tap <b>Delete other account</b>. This cannot be undone.</li>
                  <li>Tell the player to send new loads to the room they keep. Loads to the other room no longer count.</li>
                </ol>
              </details>
              <StaffSearch value={search} onChange={setSearch} label="Search name, phone or ID" />
              {shown.length === 0 && <p className="gc-muted">No player found.</p>}
              <div className="dbl-list">{shown.map((player) => <Player key={player.phone} player={player} opening={opening && (opening.phone === player.phone ? opening.id : -1)} onOpen={open} onDone={load} />)}</div>
            </>
          )}
        </div>
      )}
    </AppLayout>
  )
}
