import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { COMING_SOON, MINI_GAMES, TILE_SIZES, tilePicture } from '../../data/gameTiles'
import { POPULAR_GAMES } from '../../data/popularGames'
import { searchGames } from '../../gameSearch'
import { useOrderedGames } from '../../useOrderedGames'
import { trackEvent } from '../../analytics'
import { useGamesWeek } from '../../useGamesWeek'
import { useRoomFeatures } from '../../roomFeatures'
import { AppLayout } from '../layout/AppLayout'
import { GameMark, GameMarkColors } from '../ui/GameMarks'
import { Icon } from '../ui/Icon'
import './PopularGames.css'

const TRENDING = 4

const Picture = ({ id, kind }) => {
  const { src, srcSet } = tilePicture(id)
  const [width, height] = kind === 'big' ? [960, 756] : kind === 'mini' ? [640, 676] : [640, 533]
  return <img src={src} srcSet={srcSet} sizes={TILE_SIZES[kind]} width={width} height={height} decoding="sync" alt="" />
}

// Opens a game: in its lounge when it has one, or on its own page.
function PlayLink({ game, className, children }) {
  if (game.slug) return <Link to={`/customer/games/${game.slug}`} className={className} aria-label={`Play ${game.name} in the lounge`}>{children}</Link>
  return <a href={game.url} target="_blank" rel="noopener noreferrer" className={className} aria-label={`Play ${game.name} (opens in a new tab)`} onClick={() => trackEvent('open_game', { game_name: game.name, where: 'external' })}>{children}</a>
}

// A row that slides sideways: which page of it is in view, how many there are, and how to turn it.
function useSlider(count) {
  const track = useRef(null)
  const [place, setPlace] = useState({ page: 0, pages: 1 })
  useEffect(() => {
    const row = track.current
    if (!row) return undefined
    const read = () => {
      const pages = Math.max(1, Math.ceil((row.scrollWidth - 8) / row.clientWidth))
      const end = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4
      const page = end ? pages - 1 : Math.min(pages - 1, Math.round(row.scrollLeft / row.clientWidth))
      setPlace((now) => (now.page === page && now.pages === pages ? now : { page, pages }))
    }
    read()
    row.addEventListener('scroll', read, { passive: true })
    window.addEventListener('resize', read)
    return () => { row.removeEventListener('scroll', read); window.removeEventListener('resize', read) }
  }, [count])
  const turnTo = (page) => track.current?.scrollTo({ left: page * track.current.clientWidth, behavior: 'smooth' })
  return { track, ...place, turnTo }
}

function Dots({ slider, label }) {
  if (slider.pages < 2) return null
  return (
    <div className="games-dots">
      {Array.from({ length: slider.pages }, (_, index) => (
        <button key={index} type="button" className={index === slider.page ? 'is-active' : ''} aria-label={`${label}, page ${index + 1} of ${slider.pages}`} aria-current={index === slider.page ? 'true' : undefined} onClick={() => slider.turnTo(index)} />
      ))}
    </div>
  )
}

function Arrows({ slider, label }) {
  if (slider.pages < 2) return null
  return (
    <>
      {slider.page > 0 && <button type="button" className="games-arrow is-prev" aria-label={`Previous ${label}`} onClick={() => slider.turnTo(slider.page - 1)}><Icon name="chevron-left" /></button>}
      {slider.page < slider.pages - 1 && <button type="button" className="games-arrow is-next" aria-label={`More ${label}`} onClick={() => slider.turnTo(slider.page + 1)}><Icon name="chevron" /></button>}
    </>
  )
}

function MiniGames() {
  const slider = useSlider(MINI_GAMES.length)
  // `data` is null until the first answer: the line keeps its place, empty, so nothing jumps.
  const { data } = useGamesWeek()
  const week = data?.week
  const points = !data || week
  return (
    <section className={`mini-games${slider.pages > 1 ? ' is-sliding' : ''}`} aria-labelledby="mini-games-title">
      <h2 id="mini-games-title" className="mini-games-title">
        <GameMark name="coin" /><GameMark name="crown" />
        <span className="games-gold">Free {points && <>bonus <i>points</i> </>}games</span>
        <GameMark name="crown" /><GameMark name="coin" />
      </h2>
      {points && (
        <div className={`mini-games-win${week ? '' : ' is-waiting'}`} aria-hidden={!week}>
          <GameMark name="medal" />
          <p>
            <strong><span>Win up to</span> <b className="games-gold">{(week?.limit ?? 500).toLocaleString('en-US')}</b> <span>points per</span> <em className="games-gold">week</em></strong>
            <small>{week?.tier || 'Bronze'} tier{week && !week.message && ` · ${week.left.toLocaleString('en-US')} left`}</small>
          </p>
          <GameMark name="medal" />
        </div>
      )}
      {week?.message && <p className="mini-games-note">{week.message}</p>}
      <div className="games-slider">
        <div className="mini-games-row" ref={slider.track}>
          {MINI_GAMES.map(({ id, name, play }) => {
            const inside = (
              <>
                <Picture id={id} kind="mini" />
                <span className="mini-game-pill"><GameMark name={!play ? 'lock' : points ? 'coin' : 'play'} />{!play ? 'Coming soon' : points ? 'Free points' : 'Play now'}</span>
              </>
            )
            return play
              ? <Link key={id} to={`/customer/games/${id}`} className="mini-game is-open" aria-label={`Play ${name}`}>{inside}</Link>
              : <div key={id} className="mini-game" role="img" aria-label={`${name}, coming soon`}>{inside}</div>
          })}
        </div>
        <Arrows slider={slider} label="free games" />
      </div>
      <Dots slider={slider} label="Free games" />
    </section>
  )
}

function BigGames({ games }) {
  const slider = useSlider(games.length)
  return (
    <section aria-label="Play now">
      <div className="games-slider">
        <div className="big-games-row" ref={slider.track}>
          {games.map((game) => (
            <PlayLink key={game.id} game={game} className={`big-game is-${game.id}`}>
              <Picture id={`${game.id}-big`} kind="big" />
              <span className="big-game-play"><GameMark name="play" /> Play Now</span>
            </PlayLink>
          ))}
        </div>
        <Arrows slider={slider} label="games" />
      </div>
      <Dots slider={slider} label="Games" />
    </section>
  )
}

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
      {freeGames && <MiniGames />}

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
