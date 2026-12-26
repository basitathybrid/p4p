import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { missionStatus } from '../../missionDisplay'
import { MissionIcon, MissionTitle } from './MissionIcon'
import dailyMissionsPicture from '../../assets/gold/target.png'

// Phones and tablets: today's missions one at a time. Players swipe between them
// (or tap the dots), like the Popular Games row.

function rewardLabel(reward) {
  const points = String(reward || '').match(/\d[\d,]*/)?.[0]
  return points ? `+${points} Points` : String(reward || '')
}

export function MissionCarousel({ missions, loading, error, refreshing, onRefresh }) {
  const trackRef = useRef(null)
  const [current, setCurrent] = useState(0)

  useEffect(() => {
    const track = trackRef.current
    if (!track) return undefined
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (track.clientWidth) setCurrent(Math.round(track.scrollLeft / track.clientWidth))
      })
    }
    track.addEventListener('scroll', onScroll, { passive: true })
    return () => { track.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [missions.length])

  function goTo(index) {
    const track = trackRef.current
    if (track) track.scrollTo({ left: index * track.clientWidth, behavior: 'smooth' })
  }

  return (
    <section className="cm-missions" aria-labelledby="cm-missions-title">
      <div className="cm-missions-head">
        <h2 id="cm-missions-title">
          <Link to="/customer/missions"><span className="stat-picture heading-picture"><img src={dailyMissionsPicture} alt="" /></span> Daily Mission</Link>
        </h2>
        {onRefresh && (
          <button type="button" className={`cm-missions-refresh${refreshing ? ' is-spinning' : ''}`} aria-label="Refresh missions" disabled={refreshing} onClick={onRefresh}>
            <Icon name="refresh" />
          </button>
        )}
      </div>

      {loading && !missions.length && <p className="cm-missions-message" role="status">Loading daily missions...</p>}
      {error && !missions.length && <p className="cm-missions-message is-error" role="alert">{error}</p>}
      {!loading && !error && !missions.length && <p className="cm-missions-message">No missions today. Check back tomorrow.</p>}

      {missions.length > 0 && (
        <>
          <div className="cm-missions-track" ref={trackRef} aria-roledescription="carousel">
            {missions.map((mission, index) => {
              const progress = Number(mission.progress) || 0
              const target = Number(mission.target) || 0
              const percent = target > 0 ? Math.min(100, Math.max(0, (progress / target) * 100)) : 0
              return (
                <article
                  key={mission.id}
                  className={`cm-mission${mission.completed ? ' is-complete' : ''}${mission.link ? ' has-mission-link' : ''}`}
                  aria-roledescription="slide"
                  aria-label={`${index + 1} of ${missions.length}: ${mission.title}`}
                >
                  <MissionIcon mission={mission} className="cm-coin cm-mission-coin" />
                  <div className="cm-mission-copy">
                    <MissionTitle mission={mission} />
                    <p>{mission.description}</p>
                    <div className="cm-mission-progress">
                      <span className="cm-mission-track" role="progressbar" aria-label={`${mission.title} progress`} aria-valuemin="0" aria-valuemax={target} aria-valuenow={Math.min(progress, target)}>
                        <span style={{ width: `${percent}%` }} />
                      </span>
                      <b>{Math.min(progress, target)}/{target}</b>
                    </div>
                  </div>
                  <div className="cm-mission-side">
                    <strong className="cm-mission-reward">{rewardLabel(mission.reward)}</strong>
                    <span className="cm-mission-status">{missionStatus(mission)}</span>
                  </div>
                </article>
              )
            })}
          </div>
          {missions.length > 1 && (
            <div className="cm-missions-dots">
              {missions.map((mission, index) => (
                <button
                  key={mission.id}
                  type="button"
                  className={index === current ? 'is-active' : ''}
                  aria-label={`Show mission ${index + 1}: ${mission.title}`}
                  aria-current={index === current ? 'true' : undefined}
                  onClick={() => goTo(index)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}
