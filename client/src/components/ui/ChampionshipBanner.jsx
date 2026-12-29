import { Link } from 'react-router-dom'
import { contestDays, countdown } from '../../championship'
import { useNow } from '../../useNow'
import { Icon } from './Icon'
import { PrizeTv } from './PrizeTv'
import './ChampionshipBanner.css'

const SPARKS = [[52, 14, 0], [94, 20, 1.1], [60, 78, 2], [97, 66, .5], [76, 6, 1.6]]

// The Referral Championship on the player's home and Promos pages: the TV to win, lights that run
// around the edge, and the time left. Opens its own page.
export function ChampionshipBanner({ championship }) {
  const now = useNow(10000)
  const { state, winner, rules } = championship
  const clock = state === 'over' ? null : countdown(championship, now)
  const days = rules ? `${contestDays(rules)}-Day ` : ''
  return (
    <Link to="/customer/championship" className={`tv-banner${clock ? '' : ' is-over'}`}>
      <span className="tv-rays" aria-hidden="true" />
      <svg className="tv-lights" aria-hidden="true"><rect width="100%" height="100%" rx="15" /><rect width="100%" height="100%" rx="15" /></svg>
      <span className="tv-words">
        <span className="tv-pill"><Icon name="trophy" /> {days}Referral Championship</span>
        <strong><span>Win a <em>free</em></span><b>55” Smart TV</b></strong>
        <span className="tv-how">{clock ? 'Invite friends. Most referrals wins!' : winner ? <>Winner: <b>{winner.name}</b></> : 'Ended. The results are being checked.'}</span>
        <span className="tv-row">
          <span className="tv-go">{clock ? 'Join now' : 'See results'} <Icon name="chevron" /></span>
          {clock && <span className="tv-clock"><small>{clock.label}</small>{clock.parts.map(([value, unit]) => <span key={unit}><b>{value}</b> {unit}</span>)}</span>}
        </span>
      </span>
      <PrizeTv className="tv-prize" />
      {SPARKS.map(([left, top, delay]) => <i key={left} className="tv-spark" aria-hidden="true" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${delay}s` }} />)}
    </Link>
  )
}
