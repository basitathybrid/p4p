import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { useRoomFeatures } from '../../roomFeatures'
import { useMyCashback } from '../pages/Cashback'
import { useMyDepositPoints } from '../../useMyDepositPoints'
import { homeEarn } from '../../homeEarn'
import { welcomeFor } from '../../tierWelcome'
import './EarnHomeCard.css'

// Part of the player's member card on the home page (the welcome banner on desktop): the cashback
// and the points a deposit gives them now. Shows only what is switched on in their room.
// Give it the tier as its key, so it loads the new rates when the tier changes on screen.
export function EarnHomeCard({ usage }) {
  const { features } = useRoomFeatures('customer')
  const { data: cashback } = useMyCashback(features.cashback === true)
  const points = useMyDepositPoints(features.daily_missions === true)
  const card = homeEarn(cashback, points, welcomeFor(usage))
  if (!card) return null
  return (
    <div className={`earn-home${card.welcome ? ' is-welcome' : ''}`} role="group" aria-label={card.title}>
      {card.tiles.length > 0 && (
        <div className={`earn-home-tiles${card.tiles.length > 1 ? ' has-two' : ''}`}>
          {card.tiles.map((tile) => (
            <Link key={tile.key} to={tile.to} className="earn-home-tile">
              <span className="earn-home-icon"><Icon name={tile.icon} /></span>
              <span className="earn-home-copy">
                <strong>{tile.big}</strong>
                <span>{tile.text}</span>
                {tile.note && <small className={tile.mustShow ? 'is-must' : undefined}>{tile.note}</small>}
              </span>
            </Link>
          ))}
        </div>
      )}
      {card.waiting && <Link to="/customer/cashback" className="earn-home-waiting">{card.waiting}</Link>}
    </div>
  )
}
