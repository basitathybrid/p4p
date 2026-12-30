import { useEffect, useRef, useState } from 'react'
import { AppLayout } from '../layout/AppLayout'
import { StaffTitle } from '../ui/PageTitle'
import { Icon } from '../ui/Icon'
import { POPULAR_GAMES } from '../../data/popularGames'
import { orderGames } from '../../gameOrder'
import { requestGameOrder } from '../../warmUpStaff'
import { useStaffRemembered } from '../../staffMemory'
import { notifyAuditLogUpdated } from '../../auditEvents'
import './SupervisorGames.css'

// Master account only: the order of the games on the players' Games page and home page.

function ArrangeGames() {
  const [order, setOrder] = useStaffRemembered('supervisor', 'gameOrder')
  const [error, setError] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [busy, setBusy] = useState(false)

  const changed = useRef(false)

  // An answer that was still on its way must not undo a move made meanwhile.
  useEffect(() => {
    requestGameOrder().then((data) => { if (!changed.current) setOrder(data.order) }).catch((problem) => setError(problem.message))
  }, [setOrder])

  if (error) return <div className="status-banner error" role="alert">{error}</div>
  // Until the order is known the rows keep their places, empty, so nothing jumps.
  const games = orderGames(POPULAR_GAMES, order)

  async function move(from, to) {
    const next = games.map((game) => game.id)
    next.splice(to, 0, ...next.splice(from, 1))
    changed.current = true
    setBusy(true)
    setOrder(next)
    try {
      await requestGameOrder({ method: 'PUT', body: JSON.stringify({ order: next }) })
      setStatus({ type: 'success', message: 'Saved. Players see this order now.' })
      notifyAuditLogUpdated()
    } catch (problem) {
      setOrder(order)
      setStatus({ type: 'error', message: problem.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="arrange-games" aria-labelledby="arrange-games-title">
      <header>
        <h2 id="arrange-games-title">Order of the games</h2>
        <p>Players see this order on their Home and Games pages.</p>
      </header>
      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}
      <ol className={`arrange-games-list${order ? '' : ' is-waiting'}`} aria-busy={!order}>
        {games.map((game, index) => (
          <li key={game.id}>
            <span className="arrange-games-number">{index + 1}</span>
            <span className="arrange-games-picture">{order && <img src={game.small} alt="" />}</span>
            <span className="arrange-games-name">{order && <><b>{game.name}</b>{index === 0 && <small>Shown big</small>}</>}</span>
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

export function SupervisorGamesPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="games">Arrange Games</StaffTitle></div>
      <ArrangeGames />
    </AppLayout>
  )
}
