import { Link } from 'react-router-dom'
import { POPULAR_GAMES } from '../../data/popularGames'
import { AppLayout } from '../layout/AppLayout'
import './PopularGames.css'
import { trackEvent } from '../../analytics'

function PlayLink({ game, className }) {
  if (game.slug) {
    return (
      <Link to={`/customer/games/${game.slug}`} className={className} aria-label={`Play ${game.name} now in the lounge`}>
        <span>Play now in Lounge</span>
        <span aria-hidden="true">→</span>
      </Link>
    )
  }

  return (
    <a href={game.url} target="_blank" rel="noopener noreferrer" className={className} aria-label={`Play ${game.name} (opens in a new tab)`} onClick={() => trackEvent('open_game', { game_name: game.name, where: 'external' })}>
      <span>Play Now</span>
      <span aria-hidden="true">→</span>
    </a>
  )
}

function PopularGames() {
  const [featured, ...others] = POPULAR_GAMES

  return (
    <div className="popular-games-page">
      <header className="popular-games-hero">
        <Link to="/customer" className="popular-games-back">← Back to dashboard</Link>
        <p className="popular-games-kicker">Play · Earn · Redeem</p>
        <h1>Popular Games</h1>
        <p className="popular-games-subtitle">Pick a game, start playing and keep earning perks.</p>
      </header>

      {featured && (
        <article className="popular-games-featured">
          <img src={featured.image} alt="" />
          <div className="popular-games-featured-copy">
            <span className="popular-games-badge">Featured</span>
            <h2>{featured.name}</h2>
            <PlayLink game={featured} className="popular-games-play" />
          </div>
        </article>
      )}

      <section className="popular-games-grid" aria-label="All games">
        {others.map((game) => (
          <article key={game.name} className="popular-games-card">
            <div className="popular-games-card-art">
              <img src={game.image} alt="" />
            </div>
            <div className="popular-games-card-body">
              <h3>{game.name}</h3>
              <PlayLink game={game} className="popular-games-play small" />
            </div>
          </article>
        ))}
      </section>
    </div>
  )
}

export function CustomerGamesPage() {
  return <AppLayout route="customer"><PopularGames /></AppLayout>
}
