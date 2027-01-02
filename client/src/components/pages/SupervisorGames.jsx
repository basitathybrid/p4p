import { useEffect, useRef, useState } from 'react'
import { AppLayout } from '../layout/AppLayout'
import { StaffTitle } from '../ui/PageTitle'
import { Icon } from '../ui/Icon'
import { POPULAR_GAMES } from '../../data/popularGames'
import { MINI_GAMES, tilePicture } from '../../data/gameTiles'
import { NEW_GAMES } from '../../data/newGames'
import { orderGames } from '../../gameOrder'
import { gameOrders, requestGameOrder } from '../../warmUpStaff'
import { useRoomFeatures } from '../../roomFeatures'
import { onBasicPages } from '../../staffRole'
import { useStaffRemembered } from '../../staffMemory'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { MasterOnly } from '../ui/MasterOnly'
import { draftProblem, fromDraft, requestFreeGames, toDraft, TIERS } from '../../freeGameSettings'
import { formatPoints } from '../../promos'
import './GameCredit.css'
import './Promos.css'
import './SupervisorGames.css'

// Master account only: the order of the games, the mini games and the "New game" banner on the players' pages, and the points of the free games.

// The three lists of games. The last two are only for a room that has the free games.
const LISTS = [
  { list: 'order', title: 'Order of the games', note: 'Players see this order on their Home and Games pages.', games: POPULAR_GAMES.map(({ id, name, small }) => ({ id, name, picture: small })), first: 'Shown big' },
  { list: 'mini', title: 'Mini games', note: 'The row of free games at the top of the Games page. Locked chests always come last.', games: MINI_GAMES.map(({ id, name }) => ({ id, name, picture: tilePicture(id).src, square: true })), free: true },
  { list: 'new', title: 'New games banner', note: 'The moving “New game” banner on Home. It starts with the first one.', games: NEW_GAMES.map(({ id, name, phone }) => ({ id, name, picture: phone })), first: 'Shown first', free: true },
]

function ArrangeGames({ freeGames }) {
  const [orders, setOrders] = useStaffRemembered('supervisor', 'gameOrders')
  const [error, setError] = useState('')
  const changed = useRef(false)

  // An answer that was still on its way must not undo a move made meanwhile.
  useEffect(() => {
    requestGameOrder().then((data) => { if (!changed.current) setOrders(gameOrders(data)) }).catch((problem) => setError(problem.message))
  }, [setOrders])

  if (error) return <div className="status-banner error" role="alert">{error}</div>
  const put = (list, order) => { changed.current = true; setOrders((now) => ({ ...now, [list]: order })) }
  return LISTS.filter(({ free }) => !free || freeGames).map((list) => <GameList key={list.list} {...list} order={orders?.[list.list]} onOrder={put} />)
}

function GameList({ list, title, note, games: usual, first, order, onOrder }) {
  const [status, setStatus] = useState({ type: '', message: '' })
  const [busy, setBusy] = useState(false)
  // Until the order is known the rows keep their places, empty, so nothing jumps.
  const games = orderGames(usual, order)

  async function move(from, to) {
    const next = games.map((game) => game.id)
    next.splice(to, 0, ...next.splice(from, 1))
    setBusy(true)
    onOrder(list, next)
    try {
      await requestGameOrder({ method: 'PUT', body: JSON.stringify({ list, order: next }) })
      setStatus({ type: 'success', message: 'Saved. Players see this order now.' })
      notifyAuditLogUpdated()
    } catch (problem) {
      onOrder(list, order)
      setStatus({ type: 'error', message: problem.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="arrange-games" aria-labelledby={`arrange-${list}-title`}>
      <header>
        <h2 id={`arrange-${list}-title`}>{title}</h2>
        <p>{note}</p>
      </header>
      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}
      <ol className={`arrange-games-list${first ? ' has-first' : ''}${order ? '' : ' is-waiting'}`} aria-busy={!order}>
        {games.map((game, index) => (
          <li key={game.id}>
            <span className="arrange-games-number">{index + 1}</span>
            <span className={`arrange-games-picture${game.square ? ' is-square' : ''}`}>{order && <img src={game.picture} alt="" />}</span>
            <span className="arrange-games-name">{order && <><b>{game.name}</b>{first && index === 0 && <small>{first}</small>}</>}</span>
            <span className="arrange-games-buttons">
              <button type="button" disabled={!order || busy || index === 0} onClick={() => move(index, index - 1)} aria-label={`Move ${game.name} up`}><Icon name="chevron-up" /></button>
              <button type="button" disabled={!order || busy || index === games.length - 1} onClick={() => move(index, index + 1)} aria-label={`Move ${game.name} down`}><Icon name="chevron-down" /></button>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

// How many points the free games give a week, for each tier.
function FreeGamePoints() {
  const [data, setData] = useStaffRemembered('supervisor', 'freeGames')
  const [draft, setDraft] = useState(() => (data ? toDraft(data) : null))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  useEffect(() => {
    let current = true
    requestFreeGames('Manage')
      .then((latest) => { if (current) { setData(latest); setDraft((typed) => typed || toDraft(latest)) } })
      .catch((problem) => { if (current) setError(problem.message) })
    return () => { current = false }
  }, [setData])

  if (!data || !draft) return error ? <div className="status-banner error" role="alert">{error}</div> : null
  const problem = draftProblem(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(data))
  const { week } = data
  const change = (changes) => { setStatus(''); setError(''); setDraft((typed) => ({ ...typed, ...changes })) }

  const save = async (event) => {
    event.preventDefault()
    if (problem || !dirty || saving) return
    setSaving(true)
    setError('')
    try {
      const saved = await requestFreeGames('Settings', { method: 'PUT', body: JSON.stringify(fromDraft(draft)) })
      setData({ ...data, enabled: saved.enabled, limits: saved.limits, updatedBy: saved.updatedBy })
      setDraft(toDraft(saved))
      setStatus(saved.enabled ? 'Saved. Players see these limits now.' : 'Saved. The games are for practice only now.')
      notifyAuditLogUpdated()
    } catch (problem_) {
      setError(problem_.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="arrange-games free-games" aria-labelledby="free-games-title">
      <header>
        <h2 id="free-games-title">Free points games</h2>
        <p>The most points a player can win each week in all free games together. They must win all of them to claim them. What is not full by Monday 12 AM, US Eastern, is gone.</p>
      </header>
      <MasterOnly>
        <form onSubmit={save} noValidate>
          <label className="gc-toggle">
            <input type="checkbox" checked={draft.enabled} onChange={(event) => change({ enabled: event.target.checked })} />
            <span aria-hidden="true" />
            <em>{draft.enabled ? 'Games give points' : 'Practice only, no points'}</em>
          </label>
          <div className="free-games-limits">
            {TIERS.map((tier) => (
              <label className="pm-field" key={tier}>
                <b>{tier}</b>
                <span className="gc-money"><input inputMode="numeric" aria-label={`Points a week for ${tier}`} value={draft.limits[tier]} onChange={(event) => change({ limits: { ...draft.limits, [tier]: event.target.value.replace(/\D/g, '').slice(0, 7) } })} /></span>
              </label>
            ))}
          </div>
          {problem && <p className="gc-error" role="alert">{problem}</p>}
          {status && <div className="status-banner success" role="status">{status}</div>}
          {error && <p className="gc-error" role="alert">{error}</p>}
          <div className="pm-actions"><button type="submit" className="gc-primary" disabled={!dirty || saving || Boolean(problem)}>{saving ? 'Saving…' : 'Save'}</button></div>
        </form>
      </MasterOnly>
      <footer>
        <b>This week: {formatPoints(week.points)} points won by {formatPoints(week.players)} {week.players === 1 ? 'player' : 'players'}, {formatPoints(week.claimed || 0)} claimed</b>
        {week.top.length > 0 && <ol>{week.top.map((player) => <li key={player.phone}><span>{player.name}</span><b>{formatPoints(player.points)}</b></li>)}</ol>}
      </footer>
    </section>
  )
}

export function SupervisorGamesPage() {
  const { features } = useRoomFeatures(onBasicPages() ? 'basic' : 'supervisor')
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="games">Arrange Games</StaffTitle></div>
      <div className="games-settings"><ArrangeGames freeGames={features.free_games === true} />{features.free_games === true && <FreeGamePoints />}</div>
    </AppLayout>
  )
}
