import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { SlidingRow } from './SlidingRow'
import { POPULAR_GAMES } from '../../data/popularGames'
import { trackEvent } from '../../analytics'

// Popular games in one row that slides. Phones show two games at once, tablets three, and the
// full-width strip on desktop (`wide`) four.
export function PopularGamesCarousel({ wide = false }) {
  return (
    <section className={`cm-games${wide ? ' is-wide' : ''}`} aria-labelledby="cm-games-title">
      <div className="cm-games-head">
        <h2 id="cm-games-title"><Icon name="gamepad" /> Popular Games</h2>
        <Link to="/customer/games" className="cm-games-all">View All <Icon name="arrowRight" /></Link>
      </div>
      <SlidingRow label="games">
        {POPULAR_GAMES.map((game) => {
          const inner = (<><span className="game-logo-art"><img src={game.image} alt="" /></span><span className="game-logo-name">{game.name}</span></>)
          return game.slug ? (
            <Link key={game.name} to={`/customer/games/${game.slug}`} className="game-logo cm-game">{inner}</Link>
          ) : (
            <a key={game.name} href={game.url} target="_blank" rel="noopener noreferrer" className="game-logo cm-game" onClick={() => trackEvent('open_game', { game_name: game.name, where: 'external' })}>{inner}</a>
          )
        })}
      </SlidingRow>
    </section>
  )
}
