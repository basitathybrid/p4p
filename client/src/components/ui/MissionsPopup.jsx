import config from '../../config'
import { compareMissions, missionPercent, missionReward, missionsDoneText } from '../../missionDisplay'
import { Icon } from './Icon'
import { MissionIcon, MissionTitle } from './MissionIcon'
import { Popup } from './Popup'
import './MissionsPopup.css'

// Today's missions, or an empty list when they can't be read: then there is nothing to show.
export function loadTodaysMissions() {
  return fetch(config.REST_API.Customer.Missions, { cache: 'no-store', headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => [...(data?.missions || [])].sort(compareMissions))
    .catch(() => [])
}

// Right after the Daily Spin: how far the player is with today's missions. The bars fill one
// after another; closing it shows the game room's home page.
export function MissionsPopup({ missions, onClose }) {
  return (
    <Popup className="missions-popup" labelledBy="missions-popup-title" describedBy="missions-popup-done" onClose={onClose}>
      <h2 id="missions-popup-title"><span>Today&apos;s Missions</span></h2>
      <p id="missions-popup-done" className="missions-popup-done">{missionsDoneText(missions)}</p>
      <ul className="missions-popup-list">
        {missions.map((mission, index) => {
          const target = Number(mission.target) || 0
          const progress = mission.completed ? target : Math.min(Number(mission.progress) || 0, target)
          return (
            <li key={mission.id} className={`${mission.completed ? 'is-complete' : ''}${mission.link ? ' has-mission-link' : ''}`} style={{ '--i': Math.min(index, 6) }}>
              <MissionIcon mission={mission} className="missions-popup-icon" />
              <div className="missions-popup-copy">
                <MissionTitle mission={mission} />
                {mission.description && <p>{mission.description}</p>}
                <div className="missions-popup-progress">
                  <span className="missions-popup-bar" role="progressbar" aria-label={`${mission.title} progress`} aria-valuemin="0" aria-valuemax={target} aria-valuenow={progress}>
                    <i style={{ width: `${missionPercent(mission)}%` }} />
                  </span>
                  <b>{progress}/{target}</b>
                </div>
              </div>
              <div className="missions-popup-side">
                <strong>{missionReward(mission.reward)}</strong>
                {mission.completed && <span className="missions-popup-tick" role="img" aria-label="Completed"><Icon name="check" /></span>}
              </div>
            </li>
          )
        })}
      </ul>
      <button type="button" className="spin-button" onClick={(event) => event.currentTarget.closest('dialog').querySelector('.popup-close').click()}>Let&apos;s go!</button>
    </Popup>
  )
}
