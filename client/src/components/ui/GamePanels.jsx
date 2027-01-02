import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { LOCKED_GAMES, MINI_GAMES, TILE_SIZES, tilePicture } from '../../data/gameTiles'
import { POPULAR_GAMES } from '../../data/popularGames'
import { useOrderedGames } from '../../useOrderedGames'
import { trackEvent } from '../../analytics'
import { useCountdown, useGamesWeek } from '../../useGamesWeek'
import { gamesPanel } from '../../miniGamesBanner'
import { useRoomFeatures } from '../../roomFeatures'
import { GameMark, GameMarkColors } from './GameMarks'
import { Icon } from './Icon'
import '../pages/PopularGames.css'

// The games' rows, shared by the Games page and the banner on Home.

export const Picture = ({ id, kind }) => {
  const { src, srcSet } = tilePicture(id)
  const [width, height] = kind === 'big' ? [960, 756] : kind === 'tall' ? [720, 1056] : kind === 'mini' ? [640, 676] : kind === 'soon' ? [560, 735] : [640, 533]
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

const STEP_MS = 3200
const REST_MS = 5000 // after a finger, a mouse or the keyboard was on it

// The free games go round by themselves (Damian, 2027-01-02): a card further every few seconds, without an end.
// The row holds the cards twice; past the first set it jumps back by one set, which looks the same.
// It rests while somebody uses it, while it is out of sight and for who asked their device for less motion.
function useCarousel() {
  const track = useRef(null)
  const turn = useRef(() => {})
  useEffect(() => {
    const row = track.current
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let [settled, seen, held, restUntil] = [0, false, false, 0]
    const cards = () => [...row.querySelectorAll('.mini-game')]
    const between = (all, from, to) => all[to].offsetLeft - all[from].offsetLeft
    const jump = (by) => row.scrollTo({ left: row.scrollLeft + by, behavior: 'instant' })
    const go = (direction, page) => {
      const all = cards()
      const [step, round] = [between(all, 0, 1), between(all, 0, all.length / 2)]
      if (!step || round < row.clientWidth) return
      const far = step * (page ? Math.max(1, Math.floor(row.clientWidth / step)) : 1)
      if (direction > 0 && row.scrollLeft >= round - 1) jump(-round)
      if (direction < 0 && row.scrollLeft < far) jump(round)
      row.scrollTo({ left: (Math.round(row.scrollLeft / step) * step) + direction * far, behavior: still.matches ? 'instant' : 'smooth' })
    }
    const rest = () => { restUntil = Date.now() + REST_MS }
    // At the start a finger can also pull the row back.
    const touch = () => {
      held = true
      const all = cards()
      if (row.scrollLeft < 1) jump(between(all, 0, all.length / 2))
    }
    const release = () => { held = false; rest() }
    const onScroll = () => {
      clearTimeout(settled)
      settled = setTimeout(() => {
        const all = cards()
        const round = between(all, 0, all.length / 2)
        if (!held && row.scrollLeft >= round - 1) jump(-round)
      }, 140)
    }
    turn.current = (direction) => { rest(); go(direction, true) }
    const watch = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting }, { threshold: .4 })
    watch.observe(row)
    const timer = setInterval(() => {
      if (seen && !held && !still.matches && !document.hidden && Date.now() > restUntil && !row.matches(':hover, :focus-within')) go(1)
    }, STEP_MS)
    const events = [['scroll', onScroll], ['touchstart', touch], ['touchend', release], ['touchcancel', release], ['wheel', rest]]
    for (const [name, work] of events) row.addEventListener(name, work, { passive: true })
    return () => {
      clearInterval(timer)
      clearTimeout(settled)
      watch.disconnect()
      for (const [name, work] of events) row.removeEventListener(name, work)
    }
  }, [])
  return { track, turn: (direction) => turn.current(direction) }
}

function GamesCarousel({ className, ...games }) {
  const { track, turn } = useCarousel()
  return (
    <div className="games-slider is-sliding">
      <div className={className} ref={track}>
        <div className="games-set"><FreeGames {...games} /></div>
        <div className="games-set" aria-hidden="true"><FreeGames {...games} again /></div>
      </div>
      <button type="button" className="games-arrow is-prev" aria-label="Previous free games" onClick={() => turn(-1)}><Icon name="chevron-left" /></button>
      <button type="button" className="games-arrow is-next" aria-label="More free games" onClick={() => turn(1)}><Icon name="chevron" /></button>
    </div>
  )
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

// The free points games, and the locked ones after them, on the Home page.
function MiniGames() {
  // `data` is null until the first answer: the line keeps its place, empty, so nothing jumps.
  const { data } = useGamesWeek()
  const { amount, ready } = gamesPanel(data)
  const week = data?.week
  const points = !data || week
  return (
    <>
      <h2 id="mini-games-title" className="mini-games-title">
        <GameMark name="coin" /><GameMark name="crown" /><span className="games-gold">Mini Games</span><GameMark name="crown" /><GameMark name="coin" />
      </h2>
      {points && (
        <div className={`mini-games-win${week ? '' : ' is-waiting'}`} aria-hidden={!week}>
          <GameMark name="medal" />
          <p>
            <strong><span>Win all</span> <b className="games-gold">{amount}</b> <span>points this</span> <em className="games-gold">week</em></strong>
            <small>{week?.tier || 'Bronze'} tier{week && (ready ? ' · ready to claim' : !week.message && ` · ${week.left.toLocaleString('en-US')} to go`)}</small>
          </p>
          <GameMark name="medal" />
        </div>
      )}
      {ready ? <Link to="/customer/games" className="fg-button">Claim {ready} points</Link> : week?.message && <p className="mini-games-note">{week.message}</p>}
      <GamesCarousel className="mini-games-row" kind="mini" points={points} />
    </>
  )
}

// Who won most of this week's points in a game, at the bottom of its high card.
function WeeklyLeader({ leader, loading }) {
  return (
    <span className="mg-leader">
      <small><Icon name="crown" /><b>Weekly leader</b></small>
      <span><b>{leader ? leader.name : loading ? '\u00a0' : 'Be the first!'}</b>{leader && <i>{leader.points.toLocaleString('en-US')} {leader.points === 1 ? 'pt' : 'pts'}</i>}</span>
    </span>
  )
}

function FreeGames({ kind, points, leaders, loading, again }) {
  const tall = kind === 'tall' ? '-tall' : ''
  return (
    <>
      {MINI_GAMES.map(({ id, name }) => (
        <Link key={id} to={`/customer/games/${id}`} className={`mini-game is-open is-${id}`} aria-label={`Play ${name}`} tabIndex={again ? -1 : undefined}>
          <Picture id={id + tall} kind={kind} />
          {tall
            ? <span className="mini-game-pill"><Icon name="play" />Free play</span>
            : <span className="mini-game-pill"><GameMark name={points ? 'coin' : 'play'} />{points ? 'Free points' : 'Play now'}</span>}
          {(loading || leaders) && <WeeklyLeader leader={leaders?.[id]} loading={loading} />}
        </Link>
      ))}
      {LOCKED_GAMES.map((id) => <div key={id} className={`mini-game is-soon is-${id}`} role="img" aria-label="Locked game, coming soon"><Picture id={id + tall} kind={tall ? kind : 'soon'} /></div>)}
    </>
  )
}

// The top of the Games page (Damian's final design, 2026-12-31): what can be claimed, the meter, the
// games as high cards, and under them how long is left, the claim button or how to get more.
export function FreeGamesPanel() {
  const { data, claim } = useGamesWeek()
  const { amount, meter, ready, title, text, strong } = gamesPanel(data, useCountdown(data?.week?.endsAt))
  const [state, setState] = useState({ busy: false, claimed: 0, problem: '' })
  const waiting = data ? '' : ' is-waiting'
  const asking = useRef(false) // a fast double tap comes before the button is off
  const take = async () => {
    if (asking.current) return
    asking.current = true
    setState({ busy: true, claimed: 0, problem: '' })
    try {
      const claimed = await claim()
      setState({ busy: false, claimed, problem: '' })
      trackEvent('claim_game_points', { points: claimed })
    } catch (problem) {
      setState({ busy: false, claimed: 0, problem: problem.status ? problem.message : 'Your points could not be claimed. Please check your internet and try again.' })
    }
    asking.current = false
  }
  const [before, after] = strong ? text.split(strong) : [text, '']
  return (
    <section className="fg-panel" aria-label="Free points games">
      <header className={`fg-head${waiting}`}>
        <h2>{amount ? <>Claim your <b className="games-gold">{amount}</b> points by playing!</> : 'Play our free games!'}</h2>
        {meter && (
          <div className="fg-meter" role="progressbar" aria-label={`${meter.tier} tier, points won this week`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={meter.percent} aria-valuetext={`${meter.won} of ${meter.target} points`}>
            <span><em>{meter.tier}</em><b>{meter.won}<i>/{meter.target}</i></b></span>
            <span className="fg-track"><i style={{ transform: `scaleX(${meter.percent / 100})` }} /></span>
          </div>
        )}
      </header>
      <GamesCarousel className="fg-row" kind="tall" leaders={data?.leaders} loading={!data} />
      <footer className={`fg-foot${waiting}`} aria-live="polite">
        <div>
          <strong className="games-gold">{state.claimed && !ready ? `+${state.claimed.toLocaleString('en-US')} points added!` : title}</strong>
          <p>{state.problem || <>{before}{strong && <b>{strong}</b>}{after}</>}</p>
        </div>
        {ready && <button type="button" className="fg-button" disabled={state.busy} onClick={take}>{state.busy ? 'Claiming…' : `Claim ${ready} points`}</button>}
      </footer>
    </section>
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
        {freeGames && <MiniGames />}
        <h2 className={`mini-games-title${freeGames ? ' is-between' : ''}`}>
          <GameMark name="crown" /><span className="games-gold">Popular Games</span><GameMark name="crown" />
        </h2>
        <BigGames games={games} />
        <Link to="/customer/games" className="games-all">See all games <Icon name="arrowRight" /></Link>
      </section>
    </div>
  )
}
