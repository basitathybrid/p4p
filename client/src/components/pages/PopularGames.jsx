import { useState } from 'react'
import { Link } from 'react-router-dom'
import { COMING_SOON } from '../../data/gameTiles'
import { POPULAR_GAMES } from '../../data/popularGames'
import { searchGames } from '../../gameSearch'
import { useOrderedGames } from '../../useOrderedGames'
import { useRoomFeatures } from '../../roomFeatures'
import { AppLayout } from '../layout/AppLayout'
import { GameMark, GameMarkColors } from '../ui/GameMarks'
import { BigGames, MiniGames, Picture, PlayLink } from '../ui/GamePanels'
import { Icon } from '../ui/Icon'

const TRENDING = 4

const GameTile = ({ game }) => (
  <PlayLink game={game} className="trend-tile">
    <span className="trend-tile-art"><Picture id={game.id} kind="tile" /><span className="trend-tile-play"><GameMark name="play" /></span></span>
    <span className="trend-tile-name">{game.name}</span>
  </PlayLink>
)

const SoonTile = ({ game }) => (
  <div className="trend-tile is-soon" role="img" aria-label={`${game.name}, coming soon`}>
    <span className="trend-tile-art"><Picture id={game.id} kind="tile" /><span className="trend-tile-soon"><GameMark name="lock" /><b>Coming soon</b></span></span>
  </div>
)

function PopularGames() {
  const games = useOrderedGames(POPULAR_GAMES)
  // Only where the server says so: for now that is Freeplay Kingz.
  const freeGames = useRoomFeatures('customer').features.free_games === true
  const [search, setSearch] = useState('')
  const [all, setAll] = useState(false)
  const found = search.trim() ? searchGames(games, search) : null

  return (
    <div className="games-page">
      <GameMarkColors />
      <h1 className="games-page-name">Games</h1>
      {freeGames && <section className="mini-games" aria-labelledby="mini-games-title"><MiniGames /></section>}

      <div className="games-search">
        <label>
          <Icon name="search" />
          <input type="search" value={search} maxLength={40} placeholder="Search games" aria-label="Search games" autoComplete="off" autoCorrect="off" spellCheck="false" enterKeyHint="search" onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        </label>
        <Link to="/customer/profile" className="games-scan" aria-label="Show my Perk Pass code"><GameMark name="scan" /></Link>
      </div>

      {found ? (
        <section className="games-trending" aria-live="polite" aria-label="Games found">
          {found.length ? <div className="games-tiles">{found.map((game) => <GameTile key={game.id} game={game} />)}</div> : <p className="games-none">No game found for “{search.trim()}”.</p>}
        </section>
      ) : (
        <>
          <BigGames games={games} />
          <section className="games-trending" aria-labelledby="games-trending-title">
            <div className="games-trending-head">
              <GameMark name="crown" />
              <div><h2 id="games-trending-title">Now Trending</h2><p>Play your favorites and keep earning perks.</p></div>
              {games.length > TRENDING && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : 'View All'} <Icon name="arrowRight" /></button>}
            </div>
            <div className="games-tiles">
              {(all ? games : games.slice(0, TRENDING)).map((game) => <GameTile key={game.id} game={game} />)}
              {COMING_SOON.map((game) => <SoonTile key={game.id} game={game} />)}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

export function CustomerGamesPage() {
  return <AppLayout route="customer"><PopularGames /></AppLayout>
}
