import { Link } from 'react-router-dom'
import { useRoomFeatures } from '../../roomFeatures'
import phoneArt from '../../assets/home/stella-phone.jpg'
import wideArt from '../../assets/home/stella-wide.jpg'
import { useGamesWeek } from '../../useGamesWeek'
import { GameMark, GameMarkColors } from './GameMarks'
import './StellaBanner.css'

// The newest mini game on Home, under the mini games banner, where the room has the free games. The
// game's name is in the picture; the other words are real text. It promises free points only where the games give them.
export function StellaBanner() {
  return useRoomFeatures('customer').features.free_games === true ? <Banner /> : null
}

function Banner() {
  const { data } = useGamesWeek()
  const points = !data || data.week
  return (
    <Link to="/customer/games/stellas-magic-rose" className="stella-banner" aria-label="Play Stella’s Magic Rose, a new mini game">
      <GameMarkColors />
      <picture><source media="(min-width: 700px)" srcSet={wideArt} width="2000" height="620" /><img src={phoneArt} width="1290" height="900" alt="" loading="lazy" decoding="async" /></picture>
      <span className="stella-words">
        <b>New game</b>
        <strong>Spin with the queen</strong>
        <small>{points ? 'Win free points every day.' : 'Match 3 to win.'}</small>
      </span>
      <span className="stella-play"><GameMark name="play" /> Play now</span>
    </Link>
  )
}
