import { Link } from 'react-router-dom'
import { contestDays, countdown, isLocked, prizeLines, prizeName } from '../../championship'
import { useNow } from '../../useNow'
import { Icon } from './Icon'
import { Prize } from './Prize'
import './ChampionshipBanner.css'

const SPARKS = [[52, 14, 0], [94, 20, 1.1], [60, 78, 2], [97, 66, .5], [76, 6, 1.6]]

// The Referral Championship on the player's home and Promos pages: the prize, lights that run
// around the edge, and the time left. Opens its own page. `preview` is for the staff's form, where it opens nothing.
// Until the contest starts it is locked and opens nothing either.
export function ChampionshipBanner({ championship, preview }) {
  const now = useNow(10000)
  const { state, winner, rules } = championship
  const clock = state === 'over' ? null : countdown(championship, now)
  const days = rules ? `${contestDays(rules)}-Day ` : ''
  const { lines, size } = prizeLines(prizeName(rules))
  const locked = isLocked(championship, now)
  const Box = preview || locked ? 'div' : Link
  return (
    <Box to={preview || locked ? undefined : '/customer/championship'} className={`tv-banner${clock ? '' : ' is-over'}${locked ? ' is-locked' : ''}`}>
      <span className="tv-rays" aria-hidden="true" />
      <svg className="tv-lights" aria-hidden="true"><rect width="100%" height="100%" rx="15" /><rect width="100%" height="100%" rx="15" /></svg>
      <span className="tv-words">
        <span className="tv-pill"><Icon name="trophy" /> {days}Referral Championship</span>
        <strong><span>Win a <em>free</em></span><b style={{ '--fit': size }}>{lines.map((line) => <span key={line}>{line}</span>)}</b></strong>
        <span className="tv-how">{clock ? 'Invite friends. Most referrals wins!' : winner ? <>Winner: <b>{winner.name}</b></> : 'Ended. The results are being checked.'}</span>
        <span className="tv-row">
          <span className="tv-go">{locked ? <><Icon name="lock" /> Locked</> : <>{clock ? 'Join now' : 'See results'} <Icon name="chevron" /></>}</span>
          {clock && <span className="tv-clock"><small>{locked ? 'Unlocks In' : clock.label}</small>{clock.parts.map(([value, unit]) => <span key={unit}><b>{value}</b> {unit}</span>)}</span>}
        </span>
      </span>
      <Prize rules={rules} picture={championship.picture} className="tv-prize" />
      {SPARKS.map(([left, top, delay]) => <i key={left} className="tv-spark" aria-hidden="true" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${delay}s` }} />)}
    </Box>
  )
}
