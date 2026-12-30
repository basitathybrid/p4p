import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { LOCKED_GAMES, MINI_GAMES, TILE_SIZES, tilePicture } from '../../data/gameTiles'
import { POPULAR_GAMES } from '../../data/popularGames'
import { useOrderedGames } from '../../useOrderedGames'
import { trackEvent } from '../../analytics'
import { useGamesWeek } from '../../useGamesWeek'
import { useRoomFeatures } from '../../roomFeatures'
import { GameMark, GameMarkColors } from './GameMarks'
import { Icon } from './Icon'
import '../pages/PopularGames.css'

// The games' rows, shared by the Games page and the banner on Home.

export const Picture = ({ id, kind }) => {
  const { src, srcSet } = tilePicture(id)
  const [width, height] = kind === 'big' ? [960, 756] : kind === 'mini' ? [640, 676] : kind === 'soon' ? [560, 735] : [640, 533]
  return <img src={src} srcSet={srcSet} sizes={TILE_SIZES[kind]} width={width} height={height} decoding="sync" alt="" />
}

// Opens a game: in its lounge when it has one, or on its own page.
export function PlayLink({ game, className, children }) {
  if (game.slug) return <Link to={`/customer/games/${game.slug}`} className={className} aria-label={`Play ${game.name} in the lounge`}>{children}</Link>
  return <a href={game.url} target="_blank" rel="noopener noreferrer" className={className} aria-label={`Play ${game.name} (opens in a new tab)`} onClick={() => trackEvent('open_game', { game_name: game.name, where: 'external' })}>{children}</a>
}

// One page of a row that slides: what is in view, and the space before the next tile.
const pageWidth = (row) => row.clientWidth + (parseFloat(getComputedStyle(row).columnGap) || 0)

// A row that slides sideways: which page of it is in view, how many there are, and how to turn it.
function useSlider(count) {
  const track = useRef(null)
  const [place, setPlace] = useState({ page: 0, pages: 1 })
  useEffect(() => {
    const row = track.current
    if (!row) return undefined
    const read = () => {
      const wide = pageWidth(row)
      const pages = Math.max(1, Math.ceil((row.scrollWidth - 8) / wide))
      const end = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4
      const page = end ? pages - 1 : Math.min(pages - 1, Math.round(row.scrollLeft / wide))
      setPlace((now) => (now.page === page && now.pages === pages ? now : { page, pages }))
    }
    read()
    row.addEventListener('scroll', read, { passive: true })
    window.addEventListener('resize', read)
    return () => { row.removeEventListener('scroll', read); window.removeEventListener('resize', read) }
  }, [count])
  const turnTo = (page) => track.current?.scrollTo({ left: page * pageWidth(track.current), behavior: 'smooth' })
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

// The free points games, and the locked ones after them. `home` is the banner on the Home page.
export function MiniGames({ home = false }) {
  const slider = useSlider(MINI_GAMES.length + LOCKED_GAMES.length)
  // `data` is null until the first answer: the line keeps its place, empty, so nothing jumps.
  const { data } = useGamesWeek()
  const week = data?.week
  const points = !data || week
  return (
    <>
      <h2 id="mini-games-title" className="mini-games-title">
        <GameMark name="coin" /><GameMark name="crown" />
        <span className="games-gold">{home ? 'Mini Games' : <>Free {points && <>bonus <i>points</i> </>}games</>}</span>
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
      <div className={`games-slider${slider.pages > 1 ? ' is-sliding' : ''}`}>
        <div className="mini-games-row" ref={slider.track}>
          {MINI_GAMES.map(({ id, name }) => (
            <Link key={id} to={`/customer/games/${id}`} className="mini-game is-open" aria-label={`Play ${name}`}>
              <Picture id={id} kind="mini" />
              <span className="mini-game-pill"><GameMark name={points ? 'coin' : 'play'} />{points ? 'Free points' : 'Play now'}</span>
            </Link>
          ))}
          {LOCKED_GAMES.map((id) => <div key={id} className={`mini-game is-soon is-${id}`} role="img" aria-label="Locked game, coming soon"><Picture id={id} kind="soon" /></div>)}
        </div>
        <Arrows slider={slider} label="free games" />
      </div>
      <Dots slider={slider} label="Free games" />
    </>
  )
}

export function BigGames({ games }) {
  const slider = useSlider(games.length)
  return (
    <section aria-label="Play now">
      <div className={`games-slider${slider.pages > 1 ? ' is-sliding' : ''}`}>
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

// The one games banner on Home: the mini games above, the popular games below. A game room without
// the free games shows the popular games only.
export function GamesHomeBanner() {
  const games = useOrderedGames(POPULAR_GAMES)
  const freeGames = useRoomFeatures('customer').features.free_games === true
  return (
    <div className="games-page games-home">
      <GameMarkColors />
      <section className="mini-games" aria-label="Games">
        {freeGames && <MiniGames home />}
        <h2 className={`mini-games-title${freeGames ? ' is-between' : ''}`}>
          <GameMark name="crown" /><span className="games-gold">Popular Games</span><GameMark name="crown" />
        </h2>
        <BigGames games={games} />
        <Link to="/customer/games" className="games-all">See all games <Icon name="arrowRight" /></Link>
      </section>
    </div>
  )
}
