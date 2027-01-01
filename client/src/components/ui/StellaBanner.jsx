import { Link } from 'react-router-dom'
import { useRoomFeatures } from '../../roomFeatures'
import phoneArt from '../../assets/home/stella-phone.jpg'
import wideArt from '../../assets/home/stella-wide.jpg'
import { GameMark, GameMarkColors } from './GameMarks'
import './StellaBanner.css'

// The newest mini game on Home, under the mini games banner, where the room has the free games. The
// game's name is in the picture; the other words are real text. It gives no points, and says so.
export function StellaBanner() {
  if (useRoomFeatures('customer').features.free_games !== true) return null
  return (
    <Link to="/customer/games/stellas-magic-rose" className="stella-banner" aria-label="Play Stella’s Magic Rose, a new mini game just for fun">
      <GameMarkColors />
      <picture><source media="(min-width: 700px)" srcSet={wideArt} width="2000" height="620" /><img src={phoneArt} width="1290" height="900" alt="" loading="lazy" decoding="async" /></picture>
      <span className="stella-words">
        <b>New game</b>
        <strong>Spin with the queen</strong>
        <small>Match 3 to win. Just for fun.</small>
      </span>
      <span className="stella-play"><GameMark name="play" /> Play now</span>
    </Link>
  )
}
