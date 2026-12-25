import bronzePicture from '../../assets/gold/tier-bronze.webp'
import silverPicture from '../../assets/gold/tier-silver.webp'
import goldPicture from '../../assets/gold/tier-gold.webp'
import diamondPicture from '../../assets/gold/tier-diamond.webp'
import './TierPicture.css'

// Our own drawings for the four tiers: medals for Bronze, Silver and Gold, and a cut diamond
// for the top tier.
const MEDALS = { bronze: bronzePicture, silver: silverPicture, gold: goldPicture }

export function TierPicture({ tier, className = '' }) {
  const medal = MEDALS[String(tier || 'Bronze').toLowerCase()]
  return <span className={`tier-picture${medal ? '' : ' is-diamond'} ${className}`} aria-hidden="true"><img src={medal || diamondPicture} alt="" /></span>
}

export default TierPicture
