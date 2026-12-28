import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import cashbackPicture from '../../assets/gold/cashback-back.svg'
import giftPicture from '../../assets/gold/rewards.png'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'
import { useMyCashback } from '../pages/Cashback'
import { homeEarn } from '../../homeEarn'
import { claimHint } from '../../claimDay'
import { useNow } from '../../useNow'
import './EarnHomeCard.css'

// Part of the player's member card on the home page (the welcome banner on desktop): the cashback a
// deposit gives them now, and what they earned so far. It is in their points already.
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
        <strong><em>{card.rate}</em> Cashback</strong>
        <small>on every deposit</small>
      </span>
      <span className="earn-strip-balance">
        <small>Cashback earned</small>
        <b>{card.earned}</b>
      </span>
      {card.note && <span className="earn-strip-note">{card.note}</span>}
    </Link>
  )
}

// Opens the page where points are turned into game credit, and says when that is possible.
// Not there while game credit is off for the room.
export function ClaimRewardsButton({ claim }) {
  const hint = claimHint(claim, useNow())
  const { features } = useRoomFeatures('customer')
  if (!isPathOn(features, '/customer/game-credit')) return null
  return (
    <Link to="/customer/game-credit" className="claim-rewards">
      <img src={giftPicture} alt="" />
      <span className="claim-rewards-text"><span>Claim <em>Rewards</em></span>{hint && <small>{hint}</small>}</span>
      <Icon name="chevron" />
    </Link>
  )
}
