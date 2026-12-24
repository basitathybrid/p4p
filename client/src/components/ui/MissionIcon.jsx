import { Icon } from './Icon'
import { missionIcon, missionPicture } from '../../missionDisplay'
import activePlayerPicture from '../../assets/active-player.svg'
import powerPlayerPicture from '../../assets/power-player.svg'
import legendaryPlayerPicture from '../../assets/legendary-player.svg'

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
