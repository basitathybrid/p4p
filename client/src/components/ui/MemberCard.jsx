import { Link } from 'react-router-dom'
import myDepositsPicture from '../../assets/gold/deposits.png'
import myPointsPicture from '../../assets/gold/points.png'
import cashPicture from '../../assets/gold/cash.svg'
import welcomeBannerArt from '../../assets/play4perks-banner-art.png'
import { useIsCompactLayout } from '../layout/AppLayout'
import { PictureButton } from './PictureButton'
import { Icon } from './Icon'
import { initials } from '../../initials'
import { MemberLabel, memberClass } from './MemberLabel'
import { ClaimRewardsButton, EarnHomeCard } from './EarnHomeCard'
import { welcomeFor, welcomeName, shortDate, elapsedPercent, daysLeftLabel } from '../../tierWelcome'
import { tierProgress } from '../../tierProgress'
import { cashValue, pointsRate } from '../../homeStats'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'

// The player's own card: "Hi, Sam!", tier, cashback, points and deposits. At the top of the Cashback page
// (Damian, 2026-12-31); on Home only in game rooms without cashback, which have no such page.

function formatMoney(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

// An amount is never cut off: on phones a long one takes the picture's place too.
function StatValue({ children }) {
  return <b className={children.length > 7 ? 'is-long' : undefined}>{children}</b>
}

function CompactCard({ application, usage, profileImage, pointsBalance, pointsPerDollar, claim }) {
  const { features } = useRoomFeatures('customer')
  const name = application?.name || ''
  const firstName = name.split(' ')[0]
  const tier = usage?.reward_tier || 'Bronze'
  const welcome = welcomeFor(usage)
  const progress = tierProgress(usage)
  const points = Number(pointsBalance || 0)
  // Points are worth money only where they can be turned into game credit.
  const creditOn = isPathOn(features, '/customer/game-credit')
  return (
    <section className={`cm-summary${welcome ? ' is-welcome' : ''}`} aria-label="Your membership">
      <div className="cm-summary-top">
        <PictureButton hasPicture={Boolean(profileImage)} className="cm-summary-photo">
          {profileImage ? <img src={profileImage} alt="" /> : initials(name)}
        </PictureButton>
        <Link to="/customer/tiers" className="cm-summary-who" aria-label="See your tier and rewards">
        <span className="cm-summary-name">
          <strong>{firstName ? `Hi, ${firstName}!` : 'Welcome back!'}<span> 👋</span></strong>
          {/* Welcome Month is named under the boxes; here there is only room for the tier. */}
          <span className={memberClass({ tier, welcome })}><MemberLabel tier={tier} /></span>
        </span>
        </Link>
        <ClaimRewardsButton claim={claim} />
      </div>
      <EarnHomeCard key={usage?.reward_tier} />
      <Link to="/customer/tiers" className="cm-summary-more">
        <span className="cm-summary-stats">
          <span className="cm-stat">
            <span className="stat-picture"><img src={myPointsPicture} alt="" /></span>
            <span><small>Points Balance</small><StatValue>{pointsBalance === null || pointsBalance === undefined ? '—' : points.toLocaleString('en-US')}</StatValue></span>
          </span>
          {creditOn && <span className="cm-stat is-cash">
            <span className="stat-picture"><img src={cashPicture} alt="" /></span>
            <span><small>Cash Value (Rewards)</small><StatValue>{cashValue(pointsBalance, pointsPerDollar)}</StatValue></span>
          </span>}
          <span className="cm-stat">
            <span className="stat-picture"><img src={myDepositsPicture} alt="" /></span>
            <span><small>Deposits</small><StatValue>{formatMoney(progress.volume)}</StatValue></span>
          </span>
        </span>
        {creditOn && pointsPerDollar > 0 && <span className="points-rate"><i aria-hidden="true">i</i>{pointsRate(pointsPerDollar)}</span>}
        {welcome && (
          <span className="cm-tier cm-welcome">
            <span className="cm-tier-row">
              <span>{welcomeName(welcome)} until {shortDate(welcome.endsOn)}</span>
              <b>{daysLeftLabel(welcome)}</b>
            </span>
            <span className="cm-tier-track"><span style={{ width: `${Math.max(3, elapsedPercent(welcome))}%` }} /></span>
            <span className="cm-welcome-earned">
              Your earned tier: <b>{welcome.earnedTier}</b>
              {progress.next ? ` · ${formatMoney(progress.toGo)} to ${progress.next.name}` : ' · top tier'}
            </span>
          </span>
        )}
        {!usage?.tier_override && !welcome && (
          <span className="cm-tier">
            <span className="cm-tier-row">
              <span>{progress.next ? `${tier} → ${progress.next.name}` : `${tier} · top tier`}</span>
              <b>{progress.next ? `${formatMoney(progress.toGo)} to go` : 'Top tier reached'}</b>
            </span>
            <span className="cm-tier-track"><span style={{ width: `${progress.percent}%` }} /></span>
            <span>{progress.periodText}</span>
          </span>
        )}
      </Link>
    </section>
  )
}

function WideCard({ application, usage, profileImage, claim }) {
  const accountName = application?.name || ''
  const welcome = welcomeFor(usage)
  return (
    <section className="welcome-banner">
      <div className="welcome-brand">
        <PictureButton hasPicture={Boolean(profileImage)} className="welcome-profile-upload">
          {profileImage ? <img src={profileImage} alt={`${accountName}'s profile`} /> : <Icon name="user" />}
        </PictureButton>
        <div className="welcome-brand-tagline">Profile Picture</div>
      </div>

      <div className="welcome-copy">
        {usage && (
          <Link to="/customer/tiers" className={`${memberClass({ tier: usage.reward_tier, welcome })} welcome-member`}>
            <MemberLabel tier={usage.reward_tier || 'Bronze'} welcome={welcome} />
          </Link>
        )}
        <h1>
          {accountName ? <>Welcome back, <span className="gold-name">{accountName}</span>! 👋</> : 'Welcome back! 👋'}
        </h1>
        <p>Play more. Earn more. Get exclusive perks with Play4Perks.</p>
      </div>

      <div className="welcome-art" aria-hidden="true">
        <img src={welcomeBannerArt} alt="" className="welcome-game-art" />
      </div>
      <div className="welcome-earn">
        <EarnHomeCard key={usage?.reward_tier} />
        <ClaimRewardsButton claim={claim} />
      </div>
    </section>
  )
}

export function MemberCard(props) {
  return useIsCompactLayout() ? <CompactCard {...props} /> : <WideCard {...props} />
}
