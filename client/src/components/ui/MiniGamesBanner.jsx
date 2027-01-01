import { Link } from 'react-router-dom'
import { MINI_GAMES } from '../../data/gameTiles'
import { useRoomFeatures } from '../../roomFeatures'
import { useCountdown, useGamesWeek } from '../../useGamesWeek'
import { bannerStanding } from '../../miniGamesBanner'
import phoneArt from '../../assets/home/mini-games-phone.jpg'
import wideArt from '../../assets/home/mini-games-wide.jpg'
import { GameMark, GameMarkColors } from './GameMarks'
import { setSpinSlot } from '../../spinSlot'
import { Icon } from './Icon'
import { TreasureMeter } from './TreasureMeter'
import './MiniGamesBanner.css'

// The two games in the painted picture; a newer game is behind Play now.
const PAINTED = ['knockout-kang', 'gorilla-smash']

// On Home, only where the room has the free points games: the two open games, and what the player
// won of this week's points (the treasure meter; the limit is that of their tier). The words are real text on top of the picture, so they stay sharp.
// Under the picture is the place for the Daily Spin (SpinStrip.jsx); it is empty while there is none.
export function MiniGamesBanner() {
  const on = useRoomFeatures('customer').features.free_games === true
  return on ? <Banner /> : null
}

function Banner() {
  const { data } = useGamesWeek()
  const standing = bannerStanding(data, useCountdown(data?.week?.endsAt))
  const { tier, limit, ready, text } = standing
  return (
    <section className="mg-banner" aria-label="P4P mini games">
      <div className="mg-scene">
        <GameMarkColors />
        <picture><source media="(min-width: 700px)" srcSet={wideArt} width="2400" height="774" /><img src={phoneArt} width="1290" height="929" alt="" decoding="sync" fetchPriority="high" /></picture>
        <Link to="/customer/games" className="mg-all" aria-label="See the mini games" tabIndex={-1} />
        <div className="mg-words">
          <p className="mg-top"><b>New</b> P4P mini games</p>
          <h2><span>Throw down.</span><span>Stack bonus points.</span></h2>
        </div>
        {MINI_GAMES.filter(({ id }) => PAINTED.includes(id)).map(({ id, name }) => <Link key={id} to={`/customer/games/${id}`} className={`mg-game is-${id}`} aria-label={`Play ${name}`}><span>{name}</span></Link>)}
        <Link to="/customer/games" className="mg-play">{ready ? 'Claim now' : <><GameMark name="play" /> Play now</>}</Link>
        {limit && <TreasureMeter {...standing} waiting={!data} />}
        <div className={`mg-week${data ? '' : ' is-waiting'}`}>
          {limit && <span className="mg-tier"><Icon name="shield" /> {tier}</span>}
          <span className="mg-text">{text}</span>
        </div>
      </div>
      <div ref={setSpinSlot} />
    </section>
  )
}
