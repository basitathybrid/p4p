import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { missionIcon, missionPicture } from '../../missionDisplay'
import activePlayerPicture from '../../assets/gold/active-player.png'
import powerPlayerPicture from '../../assets/gold/power-player.png'
import commentPicture from '../../assets/gold/chat.png'
import legendaryPlayerPicture from '../../assets/gold/legendary-player.png'

const PICTURES = { active: activePlayerPicture, power: powerPlayerPicture, legendary: legendaryPlayerPicture, comment: commentPicture }

// A mission's own picture when it has one, otherwise the usual gold coin symbol.
export function MissionIcon({ mission, className }) {
  const picture = PICTURES[missionPicture(mission)]
  return (
    <span className={`${className}${picture ? ' has-picture' : ''}`}>
      {picture ? <img src={picture} alt="" /> : <Icon name={missionIcon(mission)} />}
    </span>
  )
}

// A mission's name. One with a link opens it from anywhere on its card (.has-mission-link).
export function MissionTitle({ mission }) {
  return <h3>{mission.link ? <Link to={mission.link} className="mission-link" draggable="false">{mission.title}</Link> : mission.title}</h3>
}
