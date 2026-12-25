import { Icon } from './Icon'
import { missionIcon, missionPicture } from '../../missionDisplay'
import activePlayerPicture from '../../assets/gold/active-player.webp'
import powerPlayerPicture from '../../assets/gold/power-player.webp'
import legendaryPlayerPicture from '../../assets/gold/legendary-player.webp'

const PICTURES = { active: activePlayerPicture, power: powerPlayerPicture, legendary: legendaryPlayerPicture }

// A mission's own picture when it has one, otherwise the usual gold coin symbol.
export function MissionIcon({ mission, className }) {
  const picture = PICTURES[missionPicture(mission)]
  return (
    <span className={`${className}${picture ? ' has-picture' : ''}`}>
      {picture ? <img src={picture} alt="" /> : <Icon name={missionIcon(mission)} />}
    </span>
  )
}
