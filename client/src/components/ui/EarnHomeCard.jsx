import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import cashbackPicture from '../../assets/gold/cashback-back.svg'
import giftPicture from '../../assets/gold/rewards.png'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'
import { useMyCashback } from '../pages/Cashback'
import { homeEarn } from '../../homeEarn'
import './EarnHomeCard.css'

// Part of the player's member card on the home page (the welcome banner on desktop): the cashback a
// deposit gives them now, and the cashback that is still to be loaded into their game.
// Give it the tier as its key, so it loads the new rates when the tier changes on screen.
export function EarnHomeCard() {
  const { features } = useRoomFeatures('customer')
  const { data: cashback } = useMyCashback(features.cashback === true)
  const card = homeEarn(cashback)
  if (!card) return null
  return (
    <Link to="/customer/cashback" className="earn-strip">
      <img src={cashbackPicture} alt="" />
      <span className="earn-strip-rate">
        <strong>{card.rate && <><em>{card.rate}</em> </>}Cashback</strong>
        {card.rate && <small>on every deposit</small>}
      </span>
      <span className="earn-strip-balance">
        <small>Cashback balance</small>
        <b>{card.balance}</b>
      </span>
      {card.note && <span className="earn-strip-note">{card.note}</span>}
    </Link>
  )
}

// Opens the page where points are turned into game credit. Not there while that is off for the room.
export function ClaimRewardsButton() {
  const { features } = useRoomFeatures('customer')
  if (!isPathOn(features, '/customer/game-credit')) return null
  return (
    <Link to="/customer/game-credit" className="claim-rewards">
      <img src={giftPicture} alt="" />
      <span>Claim <em>Rewards</em></span>
      <Icon name="chevron" />
    </Link>
  )
}
