import cashbackWallet from '../../assets/gold/moving/cashback-base.png'
import cashbackCoin from '../../assets/gold/moving/cashback-part.png'
import chatBubbles from '../../assets/gold/moving/chat-base.png'
import chatDots from '../../assets/gold/moving/chat-part.png'
import { ROUND_SECONDS } from '../../tileMotion'
import { DragonFire } from './DragonFire'
import './MovingPicture.css'

// The pictures on the Quick Actions tiles. A part that moves is the same picture again, cut to that
// part (see the CSS), lying exactly on the rest: standing still, it looks just like the whole picture.
// Only the coin and the typing dots have something behind them, so those are pictures of their own.
const still = (src, cut) => <img src={src} alt="" className={cut && `without-${cut}`} />
const part = (src, moves) => <img src={src} alt="" className={`is-part moves-${moves}`} />
const three = (src, moves) => [1, 2, 3].map((n) => <img key={n} src={src} alt="" className={`is-part moves-${moves} is-${n}`} />)
const star = (left, top) => <u style={{ left, top }} />

const MOTIONS = {
  dragon: (picture) => <>{still(picture)}<DragonFire /></>,
  transactions: (picture) => <>{still(picture)}{part(picture, 'arrow-left')}{part(picture, 'arrow-right')}</>,
  missions: (picture) => <>{still(picture)}{part(picture, 'tick')}{star('88%', '50%')}</>,
  tiers: (picture) => <>{still(picture, 'crown')}{part(picture, 'crown')}{star('78%', '12%')}</>,
  promos: (picture) => <img src={picture} alt="" className="moves-horn" />,
  cashback: () => <><img src={cashbackCoin} alt="" className="moves-coin" /><img src={cashbackWallet} alt="" className="is-part" /></>,
  birthday: (picture) => <>{still(picture, 'flames')}{three(picture, 'flame')}</>,
  claim: (picture) => <><img src={picture} alt="" className="moves-stack" /><em /></>,
  profile: (picture) => <>{still(picture, 'head')}{part(picture, 'head')}</>,
  refer: (picture) => <>{still(picture)}{part(picture, 'plus')}{star('92%', '50%')}</>,
  settings: (picture) => <img src={picture} alt="" className="moves-gear" />,
  chat: () => <>{still(chatBubbles)}{three(chatDots, 'dot')}</>,
  games: (picture) => <img src={picture} alt="" className="moves-pad" />,
}

// `turn` is when this tile moves within the round, in seconds (see tileTurn).
export function MovingPicture({ motion, picture, turn = 0 }) {
  return (
    <span className="stat-picture is-tile is-moving" style={{ '--round': `${ROUND_SECONDS}s`, '--turn-at': `${turn}s` }} aria-hidden="true">
      {MOTIONS[motion]?.(picture) || still(picture)}
    </span>
  )
}
