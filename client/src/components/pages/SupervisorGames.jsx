import { useEffect, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { StaffTitle } from '../ui/PageTitle'
import { Icon } from '../ui/Icon'
import { POPULAR_GAMES } from '../../data/popularGames'
import { orderGames } from '../../gameOrder'
import { notifyAuditLogUpdated } from '../../auditEvents'
import './SupervisorGames.css'

// Master account only: the order of the games on the players' Games page and home page.

async function request(options = {}) {
  const response = await fetch(config.REST_API.Games.ManageOrder, {
    cache: 'no-store', ...options, headers: { Authorization: `Bearer ${localStorage.getItem('p4p_supervisor_token')}`, 'Content-Type': 'application/json' },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Something went wrong. Please try again.'), { status: response.status })
  return data
}

function ArrangeGames() {
  const [order, setOrder] = useState(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [busy, setBusy] = useState(false)

  useEffect(() => { request().then((data) => setOrder(data.order)).catch((problem) => setError(problem.message)) }, [])

  if (error) return <div className="status-banner error" role="alert">{error}</div>
  if (!order) return <p role="status">Loading games...</p>

  const games = orderGames(POPULAR_GAMES, order)

  async function move(from, to) {
    const next = games.map((game) => game.id)
    next.splice(to, 0, ...next.splice(from, 1))
    setBusy(true)
    setOrder(next)
    try {
      await request({ method: 'PUT', body: JSON.stringify({ order: next }) })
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
    <section className="arrange-games card-light" aria-labelledby="arrange-games-title">
      <h2 id="arrange-games-title">Order of the games</h2>
      <p>Players see the games in this order on the Games page and on their home page. The first game is the big one at the top of the Games page.</p>
      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}
      <ol className="arrange-games-list">
        {games.map((game, index) => (
          <li key={game.id}>
            <span className="arrange-games-number">{index + 1}</span>
            <span className="arrange-games-picture"><img src={game.image} alt="" /></span>
            <span className="arrange-games-name"><b>{game.name}</b>{index === 0 && <small>Big at the top</small>}</span>
            <span className="arrange-games-buttons">
              <button type="button" disabled={busy || index === 0} onClick={() => move(index, index - 1)} aria-label={`Move ${game.name} up`}><Icon name="chevron" className="is-up" /></button>
              <button type="button" disabled={busy || index === games.length - 1} onClick={() => move(index, index + 1)} aria-label={`Move ${game.name} down`}><Icon name="chevron" className="is-down" /></button>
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
