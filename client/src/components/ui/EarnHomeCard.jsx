import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { useRoomFeatures } from '../../roomFeatures'
import { useMyCashback } from '../pages/Cashback'
import { useMyDepositPoints } from '../../useMyDepositPoints'
import { homeEarn } from '../../homeEarn'
import { welcomeFor } from '../../tierWelcome'
import './EarnHomeCard.css'

// Near the top of the player's home page, on every screen size: the cashback and the points a
// deposit gives them now, with a headline of its own during Welcome Month. Shows only what is
// switched on in their room.
export function EarnHomeCard({ usage }) {
  const { features } = useRoomFeatures('customer')
  const { data: cashback } = useMyCashback(features.cashback === true)
  const points = useMyDepositPoints(features.daily_missions === true)
  const card = homeEarn(cashback, points, welcomeFor(usage))
  if (!card) return null
  return (
    <section className={`earn-home${card.welcome ? ' is-welcome' : ''}`}aria-labelledby="earn-home-title">
      <div className="earn-home-head">
        <h2 id="earn-home-title">{card.title}</h2>
        {card.who && <span>{card.who}</span>}
      </div>
      {card.tiles.length > 0 && (
        <div className="earn-home-tiles">
          {card.tiles.map((tile) => (
            <Link key={tile.key} to={tile.to} className="earn-home-tile">
              <span className="earn-home-icon"><Icon name={tile.icon} /></span>
              <span className="earn-home-copy">
                <strong>{tile.big}</strong>
                <span>{tile.text}</span>
                {tile.note && <small>{tile.note}</small>}
              </span>
              <Icon name="chevron" className="earn-home-go" />
            </Link>
          ))}
        </div>
      )}
      {card.waiting && <Link to="/customer/cashback" className="earn-home-waiting">{card.waiting}</Link>}
    </section>
  )
}
