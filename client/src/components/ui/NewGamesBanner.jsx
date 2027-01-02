import { useState } from 'react'
import { Link } from 'react-router-dom'
import { NEW_GAMES } from '../../data/newGames'
import { useRoomFeatures } from '../../roomFeatures'
import { useCarousel } from '../../useCarousel'
import { useGamesWeek } from '../../useGamesWeek'
import { useOrderedGames } from '../../useOrderedGames'
import { GameMark, GameMarkColors } from './GameMarks'
import './NewGamesBanner.css'

// The newest mini games on Home, under the mini games banner, where the room has the free games. They go
// round by themselves (Damian, 2027-01-02), in the order of the Arrange Games page. Each game's name is in its
// picture; the other words are real text. Free points are promised only where the games give them.
export function NewGamesBanner() {
  return useRoomFeatures('customer').features.free_games === true ? <Banner /> : null
}

function Banner() {
  const { data } = useGamesWeek()
  const games = useOrderedGames(NEW_GAMES, 'new')
  const { track, place, turnTo } = useCarousel({ stepMs: 4500 })
  const [loaded, setLoaded] = useState(false) // after the first picture, the others come too, before they slide in
  const points = !data || data.week
  const slide = ({ id, name, phone, wide, title, win, plain }, again) => (
    <Link key={id} to={`/customer/games/${id}`} className={`ng-slide is-${id}`} aria-label={`Play ${name}, a new mini game`} tabIndex={again ? -1 : undefined}>
      <picture><source media="(min-width: 700px)" srcSet={wide} width="2000" height="620" /><img src={phone} width="1290" height="900" alt="" loading={loaded ? 'eager' : 'lazy'} decoding="async" draggable="false" onLoad={() => setLoaded(true)} /></picture>
      <span className="ng-words">
        <b>New game</b>
        <strong>{title}</strong>
        <small>{points ? win : plain}</small>
      </span>
      <span className="ng-play"><GameMark name="play" /> Play now</span>
    </Link>
  )
  return (
    <section className="ng-banner" aria-label="New mini games">
      <GameMarkColors />
      <div className="ng-track" ref={track}>
        {games.map((game) => slide(game))}
        <div className="ng-again" aria-hidden="true">{games.map((game) => slide(game, true))}</div>
      </div>
      <div className="ng-dots">
        {games.map(({ id, name }, index) => <button key={id} type="button" className={index === place ? 'is-active' : ''} aria-label={`Show ${name}`} aria-current={index === place ? 'true' : undefined} onClick={() => turnTo(index)} />)}
      </div>
    </section>
  )
}
