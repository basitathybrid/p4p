import bronzePicture from '../../assets/gold/tier-bronze.png'
import silverPicture from '../../assets/gold/tier-silver.png'
import goldPicture from '../../assets/gold/tier-gold.png'
import diamondPicture from '../../assets/gold/tier-diamond.png'
import './TierPicture.css'

// Our own drawings for the four tiers: medals for Bronze, Silver and Gold, and a cut diamond
// for the top tier.
const MEDALS = { bronze: bronzePicture, silver: silverPicture, gold: goldPicture }

export const tierPicture = (tier) => MEDALS[String(tier || 'Bronze').toLowerCase()] || diamondPicture

export function TierPicture({ tier, className = '' }) {
  const medal = MEDALS[String(tier || 'Bronze').toLowerCase()]
  return <span className={`tier-picture${medal ? '' : ' is-diamond'} ${className}`} aria-hidden="true"><img src={medal || diamondPicture} alt="" /></span>
}

export default TierPicture
