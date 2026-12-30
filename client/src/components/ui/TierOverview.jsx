import { Link } from 'react-router-dom'
import { formatDollars } from '../../homeStats'
import { tierGuide, tierProgress } from '../../tierProgress'
import { afterWelcomeText, daysLeftLabel, shortDate, welcomeFor, welcomeName } from '../../tierWelcome'
import { Icon } from './Icon'
import { TierPicture } from './TierPicture'
import { PlayerTierRules } from './TierRules'
import './TierOverview.css'

// The top of the player's Tiers & Rewards page: where they are now, and all four tiers.
export function TierOverview({ usage, rates = {} }) {
  const tier = usage?.reward_tier || 'Bronze'
  const welcome = welcomeFor(usage)
  const earned = welcome ? welcome.earnedTier : tier
  const setByRoom = Boolean(usage?.tier_override)
  const movedUp = setByRoom && Boolean(Number(usage.tier_override_up))
  const progress = tierProgress(usage)
  const { tiers, volume, next, days } = progress
  const byName = tiers.findIndex((item) => item.name === earned)
  const current = byName >= 0 ? byName : tiers.findLastIndex((item) => item.minimum <= volume)

  return (
    <>
      <section className="tier-now panel-card" aria-label="Your tier">
        <div className="tier-now-head">
          <TierPicture tier={tier} className="is-hero" />
          <div className="tier-now-name">
            <small>Your tier</small>
            <strong>{tier}</strong>
          </div>
          {welcome && <div className="tier-now-welcome"><b>{welcomeName(welcome)}</b><span>until {shortDate(welcome.endsOn)} · {daysLeftLabel(welcome)}</span></div>}
        </div>
        {setByRoom ? <p className="tier-now-note">{movedUp ? 'Your game room moved you up to this tier. Your deposits still count toward a higher one.' : 'Your game room set this tier for you.'}</p> : (
          <>
            <div className="tier-now-row">
              <span>{welcome ? 'Earned so far' : 'Now'}: <b>{earned}</b></span>
              <span>{next ? <><b>{formatDollars(progress.toGo)}</b> to {next.name}</> : 'Top tier reached'}</span>
            </div>
            <div className="tier-now-track" role="progressbar" aria-label={next ? `Deposits toward ${next.name}` : 'Top tier reached'} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress.percent)}>
              <span style={{ width: `${Math.max(2, progress.percent)}%` }} />
            </div>
            <p className="tier-now-note">
              {next ? `${formatDollars(volume)} of ${formatDollars(next.minimum)} deposited.` : `${formatDollars(volume)} deposited.`} {welcome ? afterWelcomeText(welcome) : progress.periodText}
            </p>
          </>
        )}
      </section>

      {tiers.length > 0 && (
        <section className="tier-all panel-card" aria-labelledby="tier-all-title">
          <div className="tier-all-head"><h2 id="tier-all-title">All tiers</h2><span>By your deposits in {days} days</span></div>
          <ol>
            {tiers.map((item, index) => {
              const state = index < current ? 'reached' : index === current ? 'current' : 'ahead'
              return (
                <li key={item.name} className={`is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
                  <TierPicture tier={item.name} />
                  <div className="tier-all-text">
                    <b>{item.name}</b>
                    <small>{index === 0 ? 'First deposit' : `From ${formatDollars(item.minimum)}`}</small>
                  </div>
                  <div className="tier-all-perks">
                    {rates[item.name] > 0 && <span>{rates[item.name]}% cashback</span>}
                  </div>
                  <span className={`tier-all-state is-${state}`}>
                    {state === 'reached' ? <><Icon name="check" /> Reached</>
                      : state === 'current' ? (welcome ? "You've earned this" : "You're here")
                        : setByRoom && !movedUp ? 'Locked' : `${formatDollars(Math.max(0, item.minimum - volume))} to go`}
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      )}
    </>
  )
}

// "How tiers work": the rules, and below them what counts for this player now (a tap opens it).
export function TierGuide({ usage, cashback, rates, loungeOn }) {
  const days = usage?.next_period_days || usage?.period_days || 30
  return (
    <section className="tier-how panel-card" aria-labelledby="tier-how-title">
      <div className="tier-how-head">
        <h2 id="tier-how-title">How tiers work</h2>
        {cashback && <Link to="/customer/cashback">See my cashback →</Link>}
      </div>
      <PlayerTierRules days={days} tiers={usage?.tier_thresholds || []} rates={cashback ? rates : null} />
      <h3 className="tier-how-you">For you right now</h3>
      {tierGuide(usage, { cashback, loungeOn }).map((item) => (
        <details key={item.title}>
          <summary><span className="tier-how-icon"><Icon name={item.icon} /></span><b>{item.title}</b><Icon name="chevron-down" /></summary>
          <p>{item.text}</p>
        </details>
      ))}
    </section>
  )
}
