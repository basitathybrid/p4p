import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { INACTIVE_TABS, inTab, roomActions, withPlayer } from '../../inactiveAccounts'
import { useRefreshes } from '../../live'
import { openOwnerRoom, useOwnerRooms } from '../../ownerRooms'
import { formatMoney, formatPoints } from '../../promos'
import { useRoomFeatures } from '../../roomFeatures'
import { useStaffRemembered } from '../../staffMemory'
import { AppLayout } from '../layout/AppLayout'
import { AddGameRoom } from '../ui/AddGameRoom'
import { AssignRoom } from '../ui/AssignRoom'
import { BanPopup } from '../ui/BanPlayer'
import { StaffTitle } from '../ui/PageTitle'
import { StaffSearch } from '../ui/StaffSearch'
import { formatPhone } from '../ui/SupervisorCustomerDirectory'
import { requestJson } from './GameCredit'
import './GameCredit.css'
import './SupervisorInactive.css'

const API = config.REST_API.InactiveAccounts
const STATES = { active: 'Active', inactive: 'Inactive', waiting: 'Waiting for approval', removed: 'Removed' }
const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

function Room({ room, busy, onOpen, onAct }) {
  const [asking, setAsking] = useState(false)
  return (
    <li>
      <div className="ina-room-head"><b>{room.name}</b><span className={`ina-state is-${room.state}`}>{STATES[room.state]}</span></div>
      <p className="ina-facts">
        <b>{formatPoints(room.points)} {room.points === 1 ? 'point' : 'points'} ({formatMoney(room.worth)})</b> · {room.tier}<br />
        {room.since ? `Inactive since ${day(room.since)} · ` : ''}{room.lastLoad ? `Last load ${day(room.lastLoad)}` : 'Never loaded'}<br />
        Mobile ID {room.mobileId || 'none'} · Player ID {room.playerId || 'none'}
      </p>
      {room.held > 0 && <p className="ina-held">A claim of {formatPoints(room.held)} points is waiting here.</p>}
      {asking ? (
        <div className="ina-sure" role="alert">
          <p>Remove them from {room.name}? They can’t open it any more. Their points stay, and you can put them back.</p>
          <button type="button" className="gc-btn is-no" disabled={Boolean(busy)} onClick={() => onAct('remove').then(() => setAsking(false))}>{busy === 'remove' ? 'Removing…' : 'Yes, remove'}</button>
          <button type="button" className="gc-btn" disabled={Boolean(busy)} onClick={() => setAsking(false)}>Cancel</button>
        </div>
      ) : (
        <div className="ina-buttons">
          {roomActions(room).map(([action, label]) => (
            <button key={action} type="button" className={`gc-btn${action === 'remove' ? ' is-no' : ''}`} disabled={Boolean(busy)} onClick={() => (action === 'remove' ? setAsking(true) : onAct(action))}>{busy === action ? 'Saving…' : label}</button>
          ))}
          <button type="button" className="gc-btn" disabled={Boolean(busy)} onClick={onOpen}>{busy === 'player' ? 'Opening…' : 'Details'}</button>
        </div>
      )}
    </li>
  )
}

function Player({ player, busy, onOpen, onAct, onBan, onDone }) {
  return (
    <article className="ina-player">
      <h2>{player.name} <small>{formatPhone(player.phone)}</small></h2>
      {player.banned && <p className="ina-held">This number is banned.</p>}
      <ul>{player.rooms.map((room) => <Room key={room.id} room={room} busy={busy && (busy.phone === player.phone && busy.id === room.id ? busy.action : 'other')} onOpen={() => onOpen(player, room)} onAct={(action) => onAct(player, room, action)} />)}</ul>
      <div className="ina-more">
        {!player.banned && <AddGameRoom phone={player.phone} name={player.name} className="gc-btn" onDone={onDone} />}
        {!player.banned && <AssignRoom phone={player.phone} name={player.name} className="gc-btn" onDone={onDone} />}
        <button type="button" className={`gc-btn${player.banned ? '' : ' is-no'}`} aria-haspopup="dialog" onClick={() => onBan(player)}>{player.banned ? 'Lift the ban' : 'Ban number'}</button>
      </div>
    </article>
  )
}

// Only the grandmaster (Damian, 2027-01-02): the players without a load for 30 days in every game room, who was
// removed from one, who is in several, and the banned numbers. The search finds every player.
export function SupervisorInactivePage() {
  const { platformOwner } = useRoomFeatures('supervisor')
  const { currentId } = useOwnerRooms(platformOwner === true)
  const [data, setData] = useStaffRemembered('supervisor', 'inactive-accounts')
  const [tab, setTab] = useState('inactive')
  const [search, setSearch] = useState('')
  const [found, setFound] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)
  const [banning, setBanning] = useState(null)
  const [changes, setChanges] = useState(0)
  const refreshes = useRefreshes()
  const navigate = useNavigate()
  const text = search.trim()
  const searching = text.length > 1

  useEffect(() => {
    if (!platformOwner) return
    requestJson(API.List, 'supervisor').then((next) => { setData({ players: next.players, banned: next.banned }); setError('') }).catch((problem) => setError(problem.message))
  }, [platformOwner, refreshes, changes, setData])

  useEffect(() => {
    if (!searching || !platformOwner) { setFound(null); return undefined }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      requestJson(API.Search, 'supervisor', { method: 'POST', body: JSON.stringify({ text }), signal: controller.signal })
        .then((next) => { setFound(next.players); setError('') })
        .catch((problem) => { if (!controller.signal.aborted) setError(problem.message) })
    }, 300)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [searching, text, platformOwner, changes])

  const again = useCallback(() => setChanges((count) => count + 1), [])
  const open = async (player, room) => {
    if (room.id === currentId) { navigate('/supervisor/customers', { state: { phone: player.phone } }); return }
    setBusy({ phone: player.phone, id: room.id, action: 'player' })
    try {
      await openOwnerRoom(room.id, { path: '/supervisor/customers', state: { phone: player.phone } })
    } catch (problem) {
      setError(problem.message)
      setBusy(null)
    }
  }
  const act = async (player, room, action) => {
    setBusy({ phone: player.phone, id: room.id, action })
    setError('')
    try {
      const next = await requestJson(API.Room(player.phone, room.id, action), 'supervisor', { method: 'POST' })
      setData((now) => ({ ...now, players: withPlayer(now.players, next.player) }))
      setFound((now) => now && withPlayer(now, next.player))
      notifyAuditLogUpdated()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(null)
      again()
    }
  }

  const tabs = data ? [...INACTIVE_TABS.map((item) => ({ ...item, count: inTab(data.players, item.id).length })), { id: 'banned', name: 'Banned', count: data.banned.length }] : []
  const shown = searching ? found : data && inTab(data.players, tab)
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="players">Inactive Accounts</StaffTitle></div>
      {platformOwner === false && <p className="gc-muted">Only the grandmaster can open this page.</p>}
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {platformOwner !== false && !data && !error && <p className="gc-muted">Loading…</p>}
      {data && platformOwner && (
        <div className="ina-page">
          <StaffSearch value={search} onChange={setSearch} label="Search all players: name, phone or ID" />
          {!searching && (
            <div className="ina-tabs" role="group" aria-label="Which players">
              {tabs.map((item) => <button key={item.id} type="button" aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.name} <b>{item.count}</b></button>)}
            </div>
          )}
          {!searching && tab === 'inactive' && <p className="ina-intro">No load in 30 days. They can only message the team and claim points. A load opens the account by itself.</p>}
          {!searching && tab === 'removed' && <p className="ina-intro">Taken out of a game room by you. Their points are still there. A load does not bring them back: put them back here.</p>}
          {!searching && tab === 'banned' ? (
            <>
              <p className="ina-intro">These numbers can’t sign in or sign up in any game room.</p>
              <button type="button" className="gc-btn is-no ina-ban-new" aria-haspopup="dialog" onClick={() => setBanning({})}>Ban a phone number</button>
              {data.banned.length === 0 && <p className="gc-muted">No number is banned.</p>}
              <ul className="ina-banned">
                {data.banned.map((row) => (
                  <li key={row.phone}>
                    <p><b>{row.name || 'No account'}</b> <span>{formatPhone(row.phone)}</span><small>{day(row.at)} by {row.by}{row.reason && ` · ${row.reason}`}</small></p>
                    <button type="button" className="gc-btn" aria-haspopup="dialog" onClick={() => setBanning({ ...row, banned: true })}>Lift the ban</button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              {shown === null && <p className="gc-muted">Searching…</p>}
              {shown?.length === 0 && <p className="gc-muted">{searching ? 'No player found.' : INACTIVE_TABS.find((item) => item.id === tab)?.empty}</p>}
              <div className="ina-list">{shown?.map((player) => <Player key={player.phone} player={player} busy={busy} onOpen={open} onAct={act} onBan={setBanning} onDone={again} />)}</div>
            </>
          )}
        </div>
      )}
      {banning && <BanPopup phone={banning.phone} name={banning.name} banned={Boolean(banning.banned)} onClose={() => setBanning(null)} onDone={() => { setBanning(null); again() }} />}
    </AppLayout>
  )
}
