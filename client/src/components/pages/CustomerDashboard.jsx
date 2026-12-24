import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import config from '../../config'
import { useProfilePicture } from '../../useProfilePicture'
import welcomeBannerArt from '../../assets/play4perks-banner-art.png'
import promoGiftBox from '../../assets/more-than-just-play.png'
import { welcomeFor, shortDate, elapsedPercent, daysLeftLabel, afterWelcomeText } from '../../tierWelcome'
import { tierPointsText } from '../../depositPoints'
import { tierGuide, tierProgress } from '../../tierProgress'
import { useMyCashback } from './Cashback'
import myDepositsPicture from '../../assets/my-deposits.png'
import myPointsPicture from '../../assets/my-points.png'
import myRewardsPicture from '../../assets/my-rewards.png'
import { EarnHomeCard } from '../ui/EarnHomeCard'
import { PictureButton } from '../ui/PictureButton'
import { initials } from '../../initials'
import { useMyDepositPoints } from '../../useMyDepositPoints'
import { AppLayout, useIsCompactLayout } from '../layout/AppLayout'
import { CustomerMobileHome } from '../ui/CustomerMobileHome'
import { PopularGamesCarousel } from '../ui/PopularGamesCarousel'
import { MissionCarousel } from '../ui/MissionCarousel'
import { HomeBannerCarousel } from '../ui/HomeBannerCarousel'
import { FeedHomeSection } from '../feed/CustomerFeed'
import { Icon, StatusBadge } from '../ui/Icon'
import { GlobalLoader } from '../ui/GlobalLoader'
import AnonymousSupportWidget from '../ui/AnonymousSupportWidget'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { compareMissions } from '../../missionDisplay'
import { MissionIcon } from '../ui/MissionIcon'
import dailyMissionsPicture from '../../assets/daily-missions.png'
import referFriendPicture from '../../assets/refer-friend.svg'
import completeProfilePicture from '../../assets/complete-profile.svg'
import { recallCustomerData, rememberCustomerData } from '../../customerCache'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { buildHomeStats } from '../../homeStats'

// The boxes with a picture of their own; the others keep a gold icon.
const STAT_PICTURES = { points: myPointsPicture, rewards: myRewardsPicture, period: myDepositsPicture }

function formatCurrency(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatActivityDate(value) {
  if (!value) return 'No activity yet'

  const date = new Date(value)
  return `${date.toLocaleDateString('en-US', {
      timeZone: EASTERN_TIME_ZONE,
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })} ${date.toLocaleTimeString('en-US', {
      timeZone: EASTERN_TIME_ZONE,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })}`
}

function formatActivityDateParts(value) {
  if (!value) return { date: 'No activity yet', time: '' }

  const date = new Date(value)
  return {
    date: date.toLocaleDateString('en-US', { timeZone: EASTERN_TIME_ZONE, year: 'numeric', month: 'short', day: 'numeric' }),
    time: date.toLocaleTimeString('en-US', { timeZone: EASTERN_TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true }),
  }
}

function formatWholeCurrency(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

const TIER_LADDER_ICONS = { bronze: 'star', silver: 'star', gold: 'crown', diamond: 'spark' }

// Every tier, with how much more the customer has to deposit to reach it.
function TierLadder({ tier, thresholds, volume, tierOverride, rates, points, days }) {
  if (!thresholds.length) return null
  const byName = thresholds.findIndex((threshold) => threshold.name === tier)
  const byVolume = thresholds.reduce((found, threshold, index) => (Number(threshold.minimum) <= volume ? index : found), 0)
  const currentIndex = byName >= 0 ? byName : byVolume
  const topTier = thresholds[thresholds.length - 1]
  const atTop = currentIndex === thresholds.length - 1
  const toTop = Math.max(0, Number(topTier.minimum) - volume)

  return (
    <div className="tier-ladder">
      {atTop ? (
        <div className="tier-ladder-goal"><Icon name="trophy" /><span>You&apos;ve reached <b>{topTier.name}</b>, the highest tier</span></div>
      ) : !tierOverride && (
        <div className="tier-ladder-goal"><Icon name="spark" /><span><b>{formatWholeCurrency(toTop)}</b> more to reach {topTier.name}, the top tier</span></div>
      )}
      <div className="tier-ladder-title">All tiers</div>
      <ol className="tier-ladder-list">
        {thresholds.map((threshold, index) => {
          const key = threshold.name.toLowerCase()
          const state = index < currentIndex ? 'reached' : index === currentIndex ? 'current' : 'locked'
          let pill
          if (state === 'reached') pill = <span className="tier-ladder-pill is-reached"><Icon name="check" /> Reached</span>
          else if (state === 'current') pill = <span className="tier-ladder-pill is-current">You&apos;re here</span>
          else if (tierOverride) pill = <span className="tier-ladder-pill is-locked">Locked</span>
          else {
            const toGo = Math.max(0, Number(threshold.minimum) - volume)
            pill = <span className={`tier-ladder-pill ${index === currentIndex + 1 ? 'is-next' : 'is-locked'}`}>{formatWholeCurrency(toGo)} to go</span>
          }
          return (
            <li key={threshold.name} className={`tier-ladder-step is-${state}`}>
              <span className={`tier-ladder-badge tier-${key}`}><Icon name={TIER_LADDER_ICONS[key] || 'star'} /></span>
              <span className="tier-ladder-name"><b>{threshold.name}</b><small>{index === 0 ? 'From your first deposit' : `From ${formatWholeCurrency(threshold.minimum)} in ${days} days`}</small>{rates[threshold.name] > 0 && <small className="tier-ladder-rate">{rates[threshold.name]}% cashback</small>}{points?.points[threshold.name] > 0 && <small className="tier-ladder-rate">{tierPointsText(points, threshold.name)}</small>}</span>
              {pill}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// What a tier is for and how it works, under the ladder on the Tiers & Rewards page.
function TierGuide({ usage, cashback, points, loungeOn }) {
  return (
    <section className="tier-guide panel-card">
      <h3>How tiers work</h3>
      <ul>
        {tierGuide(usage, { cashback, points, loungeOn }).map((item) => (
          <li key={item.title}>
            <span className="tier-guide-icon"><Icon name={item.icon} /></span>
            <div><b>{item.title}</b><p>{item.text}</p></div>
          </li>
        ))}
      </ul>
      {cashback && <Link to="/customer/cashback" className="tier-guide-link">See my cashback →</Link>}
    </section>
  )
}

const OVERVIEW_CARDS = ['profile', 'status', 'tier', 'promo']

function TierSection({ application, usage, profileImage }) {
  const { features } = useRoomFeatures('customer')
  const points = useMyDepositPoints(features.daily_missions === true)
  const { data } = useMyCashback(features.cashback === true)
  const cashback = data?.enabled ? data.current : null
  const rates = Object.fromEntries((cashback?.steps || []).map((step) => [step.tier, step.rate]))
  return (
    <>
      <CustomerOverview application={application} usage={usage} profileImage={profileImage} cards={['tier']} rates={rates} points={points} />
      <TierGuide usage={usage} cashback={cashback} points={points} loungeOn={isOn(features, 'game_lounge')} />
    </>
  )
}

function CustomerOverview({ application, usage, profileImage, cards = OVERVIEW_CARDS, rates = {}, points = null }) {
  const show = (card) => cards.includes(card)
  const tier = usage?.reward_tier || 'Bronze'
  const welcome = welcomeFor(usage)
  const earnedTier = welcome ? welcome.earnedTier : tier
  const progress = tierProgress(usage)
  // During Welcome Month the text above the bar already says what happens next.
  const lastsNote = welcome ? '' : ` ${progress.periodText}`
  const profileName = application?.name || ''
  const avatarText = initials(profileName, '')

  return (
    <div className={`customer-overview${cards === OVERVIEW_CARDS ? '' : ' customer-overview-section'}`}>
      {show('profile') && (
      <div className="profile-summary-card panel-card">
        <div className="profile-summary-heading">
          <div className="profile-summary-heading-title">
            <span className="profile-summary-heading-icon"><Icon name="user" /></span>
            <h3>Profile Summary</h3>
          </div>
          <button type="button" className="profile-summary-view-button">View Profile <span>→</span></button>
        </div>

        <div className="profile-card-header">
          <div className="profile-badge-wrap">
            <div className="profile-avatar">
              {profileImage ? <img src={profileImage} alt={`${profileName}'s profile`} /> : avatarText}
            </div>
            <span className="profile-online-dot" aria-label="Online" />
          </div>
          <div className="profile-header-copy">
            <h3>{profileName || ' '}</h3>
            <span className="gold-badge"><Icon name="star" /> {tier} Member</span>
            <span className="profile-subtext">Player ID: {application?.playerId || '—'}</span>
          </div>
        </div>

        <div className="profile-detail-list">
          <div className="profile-detail-item">
            <span className="detail-icon"><Icon name="user" /></span>
            <span className="detail-label">Name</span>
            <strong>{profileName || '—'}</strong>
          </div>
          <div className="profile-detail-item">
            <span className="detail-icon"><Icon name="phone" /></span>
            <span className="detail-label">Phone Number</span>
            <strong>{application?.phone || '—'}</strong>
          </div>
          <div className="profile-detail-item">
            <span className="detail-icon"><Icon name="mail" /></span>
            <span className="detail-label">Email Address</span>
            <strong>{application?.email || '—'}</strong>
          </div>
          <div className="profile-detail-item">
            <span className="detail-icon"><Icon name="info" /></span>
            <span className="detail-label">Player Mobile ID</span>
            <strong>{application?.playerMobileId || '—'}</strong>
          </div>
          <div className="profile-detail-item">
            <span className="detail-icon"><Icon name="info" /></span>
            <span className="detail-label">Player ID</span>
            <strong>{application?.playerId || '—'}</strong>
          </div>
          <div className="profile-detail-item">
            <span className="detail-icon"><Icon name="facebook" /></span>
            <span className="detail-label">Facebook Link</span>
            <strong>{application?.facebook || '—'}</strong>
          </div>
          <div className="profile-detail-item">
            <span className="detail-icon"><Icon name="instagram" /></span>
            <span className="detail-label">Instagram Handle</span>
            <strong>{application?.instagram || '—'}</strong>
          </div>
          <div className="profile-detail-item">
            <span className="detail-icon"><Icon name="telegram" /></span>
            <span className="detail-label">Telegram ID</span>
            <strong>{application?.telegram || '—'}</strong>
          </div>
        </div>
      </div>
      )}

      {show('status') && (
      <div className="verification-card panel-card">
        <div className="verification-heading">
          <div className="verification-heading-title">
            <span className="verification-heading-icon"><Icon name="user" /></span>
            <h3>Account Status</h3>
          </div>
          <button type="button" className="profile-summary-view-button">View Details <span>→</span></button>
        </div>
        <div className="verification-shield"><Icon name="shield" /></div>
        <h3>Verified</h3>
        <p>Your account is fully verified and ready to play!</p>
        <div className="verification-status">
          <span className="verification-check"><Icon name="check" /></span>
          <span>
            <strong>Phone Number Verified</strong>
            <small>You can now play, earn and redeem.</small>
          </span>
        </div>
      </div>
      )}

      {show('tier') && (
      <div className="tier-card panel-card">
        <div className="verification-heading">
          <div className="verification-heading-title">
            <span className="verification-heading-icon"><Icon name="crown" /></span>
            <h3>Current Tier</h3>
          </div>
          <Link to="/customer/tiers" className="profile-summary-view-button">View Tiers <span>→</span></Link>
        </div>
        <div className={`tier-graphic tier-${tier.toLowerCase()}`}><Icon name="star" /></div>
        <div className="tier-title">{tier}</div>
        {welcome ? (
          <div className="tier-welcome">
            <span className="tier-welcome-pill">Diamond Welcome Month · until {welcome.endsOnLabel}</span>
            <div className="tier-welcome-row"><span>Ends {shortDate(welcome.endsOn)}</span><b>{daysLeftLabel(welcome)}</b></div>
            <div className="tier-welcome-track"><span style={{ width: `${Math.max(3, elapsedPercent(welcome))}%` }} /></div>
            <p className="tier-welcome-earned">Your earned tier: <b>{earnedTier}</b>. {afterWelcomeText(welcome)}</p>
          </div>
        ) : (
          <p>From your deposits in these {progress.days} days</p>
        )}
        {!usage?.tier_override && (
          <>
            <div className="tier-progress"><span style={{ width: `${progress.percent}%` }} /></div>
            {progress.next ? (
              <>
                <div className="tier-points">{formatCurrency(progress.volume)} / {formatCurrency(progress.next.minimum)}</div>
                <small>{formatCurrency(progress.toGo)} more to reach {progress.next.name}.{lastsNote}</small>
              </>
            ) : (
              <>
                <div className="tier-points">{formatCurrency(progress.volume)} {welcome ? 'so far' : `in these ${progress.days} days`}</div>
                <small>Top tier reached.{lastsNote}</small>
              </>
            )}
          </>
        )}
        {/* The desktop home row keeps the card short; the Tiers & Rewards page shows the full ladder. */}
        {cards !== OVERVIEW_CARDS && <TierLadder tier={earnedTier} thresholds={progress.tiers} volume={progress.volume} tierOverride={Boolean(usage?.tier_override)} rates={rates} points={points} days={progress.days} />}
      </div>
      )}

      {show('promo') && (
      <div className="promo-card panel-card">
        <span className="promo-chip">LIMITED TIME</span>
        <div className="promo-art" aria-hidden="true">
          <img src={promoGiftBox} alt="" className="promo-art-image" />
        </div>
        <h3>
          <span className="promo-title-accent">EXCLUSIVE</span>
          <span className="promo-title-gold">BONUS &amp; PROMOS</span>
        </h3>
        <p>More Play. More Perks.</p>
        <button type="button" className="promo-button">Check Now <span>→</span></button>
      </div>
      )}
    </div>
  )
}

function CustomerTransactionsTable({ transactions, total, showViewAll = false }) {
  return (
    <div className="panel-card transactions-card">
      <div className="panel-header">
        <h3>{showViewAll ? 'Recent Transactions' : 'Transaction History'} <span className="transaction-count">({total} total)</span></h3>
        {showViewAll && <Link to="/customer/transactions" className="view-link">View All →</Link>}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Date / Time</th>
              <th>Type</th>
              <th>Transaction System / GR Name</th>
              <th>Amount (USD)</th>
              <th>Status</th>
              <th>Reference ID</th>
            </tr>
          </thead>
          <tbody>
            {transactions.length === 0 ? (
              <tr><td colSpan="6">No transactions yet.</td></tr>
            ) : transactions.map((row) => (
              <tr key={row.transaction_id}>
                <td>{formatActivityDate(row.transaction_datetime)}</td>
                <td><span className="type-badge buy">{row.transaction_type.toUpperCase()}</span></td>
                <td>{row.transaction_system || '—'}{row.gr_name ? <><br /><small>{row.gr_name}</small></> : null}</td>
                <td>{formatCurrency(row.transaction_amount)}</td>
                <td><StatusBadge text={row.transaction_status.toUpperCase()} tone={transactionStatusTone(row.transaction_status)} /></td>
                <td>{row.transaction_id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function transactionStatusTone(status) {
  const value = String(status || '').trim().toLowerCase()
  if (value === 'completed') return 'green'
  if (['failed', 'cancelled', 'canceled', 'rejected', 'declined'].includes(value)) return 'red'
  return 'orange'
}

// Phones and tablets: a short list instead of the wide desktop table.
function CustomerRecentTransactionsList({ transactions, title = 'Recent Transactions', total = null, showViewAll = true }) {
  return (
    <section className="panel-card cm-tx-card">
      <div className="panel-header">
        <h3>{title}{total !== null && <> <span className="transaction-count">({total} total)</span></>}</h3>
        {showViewAll && <Link to="/customer/transactions" className="view-link">View All →</Link>}
      </div>
      {transactions.length === 0 ? (
        <p className="cm-tx-empty">No transactions yet.</p>
      ) : (
        <ul className="cm-tx-list">
          {transactions.map((row) => {
            const when = formatActivityDateParts(row.transaction_datetime)
            return (
              <li key={row.transaction_id}>
                <span className="cm-tx-date"><b>{when.date}</b><small>{when.time}</small></span>
                <span className="cm-tx-game"><b>{row.gr_name || row.transaction_system || '—'}</b><small>{row.transaction_type}{row.transaction_id ? ` · #${row.transaction_id}` : ''}</small></span>
                <span className="cm-tx-amount">{formatCurrency(row.transaction_amount)}</span>
                <StatusBadge text={row.transaction_status.toUpperCase()} tone={transactionStatusTone(row.transaction_status)} />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const SECTION_TITLES = {
  profile: 'My Profile',
  tiers: 'Tiers & Rewards',
  promos: 'Bonus & Promos',
}

function CustomerApprovedDashboard({ application, usage, transactions, pointsBalance = null, summary = null, section = null }) {
  const isCompact = useIsCompactLayout()
  const welcome = welcomeFor(usage)
  const accountName = application?.name || ''
  const profileImageKey = `p4p_customer_profile_image_${application?.phone || 'demo'}`
  const { profileImage } = useProfilePicture('customer', profileImageKey)
  // Show the missions and points from the last visit at once; the fetch below refreshes them.
  const [missionState, setMissionState] = useState(() => {
    const cached = recallCustomerData('missions')
    return cached
      ? { loading: false, error: '', missions: cached.missions || [], pointsBalance: cached.pointsBalance ?? null }
      : { loading: true, error: '', missions: [], pointsBalance: null }
  })

  // Bumped by the refresh button on the phone mission card to load the missions again.
  const [missionsReload, setMissionsReload] = useState(0)
  const [missionsRefreshing, setMissionsRefreshing] = useState(false)
  // Daily Missions can be switched off for this game room by the platform owner.
  const { features } = useRoomFeatures('customer')
  const missionsOn = isOn(features, 'daily_missions')

  useEffect(() => {
    if (!missionsOn) return undefined
    const controller = new AbortController()
    const token = window.localStorage.getItem('p4p_customer_token')

    fetch(config.REST_API.Customer.Missions, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(data?.message || 'Unable to load daily missions.')
        rememberCustomerData('missions', data || {})
        setMissionState({ loading: false, error: '', missions: data?.missions || [], pointsBalance: data?.pointsBalance ?? null })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        // Keep showing the last missions if a refresh fails; only show the error when there is nothing to show.
        setMissionState((current) => (current.loading ? { loading: false, error: error.message, missions: [], pointsBalance: null } : current))
      })
      .finally(() => { if (!controller.signal.aborted) setMissionsRefreshing(false) })

    return () => controller.abort()
  }, [missionsReload, missionsOn])

  const pointsNow = missionState.pointsBalance ?? pointsBalance
  const homeStats = buildHomeStats(summary, { periodDays: usage?.period_days, points: pointsNow, features })

  const sortedMissions = [...missionState.missions].sort(compareMissions)

  const missionsSection = (
    <section className="dashboard-missions panel-card" aria-labelledby="dashboard-missions-title">
      <div className="dashboard-missions-header">
        <div className="dashboard-missions-heading">
          <span className="dashboard-missions-mark has-picture"><img src={dailyMissionsPicture} alt="" /></span>
          <div>
            <h2 id="dashboard-missions-title">Complete Today&apos;s Missions</h2>
            <p>Play, transact and log in daily to earn extra points!</p>
          </div>
        </div>
        <Link to="/customer/missions" className="dashboard-missions-view">View all <Icon name="arrowRight" /></Link>
      </div>

      <div className="dashboard-mission-list">
        {missionState.loading && <p className="dashboard-missions-message" role="status">Loading daily missions...</p>}
        {missionState.error && <p className="dashboard-missions-message error" role="alert">{missionState.error}</p>}
        {!missionState.loading && !missionState.error && missionState.missions.length === 0 && (
          <p className="dashboard-missions-message">No active missions right now. Check back later.</p>
        )}
        {sortedMissions.map((mission) => {
          const progress = Number(mission.progress) || 0
          const target = Number(mission.target) || 0
          const percent = target > 0 ? Math.min(100, Math.max(0, (progress / target) * 100)) : 0
          const reward = String(mission.reward)

          return (
            <article className={`dashboard-mission-row${mission.completed ? ' complete' : ''}`} key={mission.id}>
              <MissionIcon mission={mission} className="dashboard-mission-icon" />
              <div className="dashboard-mission-copy">
                <h3>{mission.title}</h3>
                <p>{mission.description}</p>
              </div>
              <div className="dashboard-mission-progress">
                <div className="dashboard-mission-progress-label"><span>{progress} / {target}{mission.missionType === 'Login Streak' ? ' days' : ''}</span><strong>{Math.round(percent)}%</strong></div>
                <div className="dashboard-mission-progress-track" role="progressbar" aria-label={`${mission.title} progress`} aria-valuemin="0" aria-valuemax={target} aria-valuenow={Math.min(progress, target)}>
                  <span style={{ width: `${percent}%` }} />
                </div>
              </div>
              <span className="dashboard-mission-status">{mission.completed ? 'Completed' : 'In Progress'}</span>
              <strong className="dashboard-mission-reward">{reward.startsWith('+') ? reward : `+${reward}`}</strong>
            </article>
          )
        })}
      </div>
    </section>
  )

  const statsSection = (
    <section className="dashboard-stat-grid" aria-label="Your account at a glance">
      {homeStats.map((stat) => {
        const content = (
          <>
            <span className="stat-head">
              <span>{stat.label}</span>
              {STAT_PICTURES[stat.key]
                ? <span className={`stat-picture is-large${stat.key === 'rewards' ? ' is-gift' : ''}`}><img src={STAT_PICTURES[stat.key]} alt="" /></span>
                : <span className="mini-icon"><Icon name={stat.icon} /></span>}
            </span>
            <span className="stat-value">{stat.value}</span>
            <span className="stat-note">
              {stat.note}
              {stat.status && <b className={`stat-status is-${stat.status.tone}`}>{stat.status.text}</b>}
            </span>
            {stat.link && <span className="stat-go">{stat.link.text} →</span>}
          </>
        )
        return stat.link
          ? <Link to={stat.link.to} className="dashboard-stat-card" key={stat.key}>{content}</Link>
          : <div className="dashboard-stat-card" key={stat.key}>{content}</div>
      })}
    </section>
  )

  const ctaSection = (
    <section className="bottom-cta-row">
      <div className="panel-card cta-banner profile-cta">
        <div className={`cta-mark${profileImage ? '' : ' has-picture'}`}>
          <img src={profileImage || completeProfilePicture} alt="" />
        </div>
        <div className="cta-copy">
          <h3>{profileImage ? 'Profile Photo Updated!' : 'Complete Your Profile'}</h3>
          <p>{profileImage
            ? 'Your new profile picture has been uploaded successfully.'
            : 'Keep your profile up to date for a safer and smoother experience.'}</p>
          {profileImage && <span className="profile-photo-status"><Icon name="check" /> Profile photo saved</span>}
        </div>
        <Link to="/customer/settings" className="cta-action">{profileImage ? 'Edit Profile' : 'Complete Now'} →</Link>
      </div>

      {isOn(features, 'referrals') && <div className="panel-card cta-banner referral-cta">
        <div className="cta-mark has-picture"><img src={referFriendPicture} alt="" /></div>
        <div className="cta-copy">
          <h3>Refer a Friend</h3>
          <p>Invite friends and you both earn rewards.</p>
        </div>
        <Link to="/customer/refer" className="cta-action">Invite Now →</Link>
      </div>}
    </section>
  )

  if (section) {
    return (
      <div className="customer-dashboard-shell customer-section-page">
        <div className="dashboard-inner">
          <div className="page-header compact"><h1>{SECTION_TITLES[section]}</h1></div>
          {section === 'profile' && <CustomerOverview application={application} usage={usage} profileImage={profileImage} cards={['profile', 'status']} />}
          {section === 'tiers' && (
            <>
              <TierSection application={application} usage={usage} profileImage={profileImage} />
              {statsSection}
            </>
          )}
          {section === 'promos' && <CustomerOverview application={application} usage={usage} profileImage={profileImage} cards={['promo']} />}
        </div>
      </div>
    )
  }

  if (isCompact) {
    return (
      <div className="customer-dashboard-shell customer-compact-home">
        <CustomerMobileHome
          application={application}
          usage={usage}
          profileImage={profileImage}
          pointsBalance={pointsNow}
          rewardsEarned={summary?.rewards?.total}
          missions={missionState.missions}
        >
          {missionsOn && <MissionCarousel
            missions={sortedMissions}
            loading={missionState.loading}
            error={missionState.error}
            refreshing={missionsRefreshing}
            onRefresh={() => { setMissionsRefreshing(true); setMissionsReload((count) => count + 1) }}
          />}
          <CustomerRecentTransactionsList transactions={transactions.slice(0, 3)} />
        </CustomerMobileHome>
      </div>
    )
  }

  return (
    <>
    <div className="customer-dashboard-shell">
      <div className="dashboard-inner">
        <HomeBannerCarousel />
        <section className="welcome-banner">
          <div className="welcome-brand">
            <PictureButton hasPicture={Boolean(profileImage)} className="welcome-profile-upload">
              {profileImage ? <img src={profileImage} alt={`${accountName}'s profile`} /> : <Icon name="user" />}
            </PictureButton>
            <div className="welcome-brand-tagline">Profile Picture</div>
          </div>

          <div className="welcome-copy">
            {usage && (
              <Link to="/customer/tiers" className={`cm-member welcome-member${welcome ? ' is-welcome' : ''}`}>
                <Icon name="star" /> {welcome ? 'Diamond Member · Welcome Month' : `${usage.reward_tier || 'Bronze'} Member`}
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
          <EarnHomeCard usage={usage} />
        </section>

        <section className="top-cards-grid">
          <CustomerOverview application={application} usage={usage} profileImage={profileImage} />
        </section>

        <div className="feed-home-desktop"><FeedHomeSection /></div>

        {missionsOn && missionsSection}

        {statsSection}

        <PopularGamesCarousel wide />

        <CustomerTransactionsTable
          transactions={transactions}
          total={usage?.transactionTotal ?? transactions.length}
          showViewAll
        />

        {ctaSection}
      </div>
    </div>
    <AnonymousSupportWidget role="customer" />
    </>
  )
}

const STATUS_COPY = {
  pending_review: {
    title: 'Application Pending Review',
    body: "Your signup has been submitted and is awaiting review by your game room's staff. You will be able to view your full profile once approved.",
    icon: 'bell',
  },
  rejected: {
    title: 'Application Not Approved',
    body: 'Your application was not approved. You may resubmit your signup with updated details.',
    icon: 'info',
  },
}

function CustomerStatusCard({ status, application }) {
  const copy = STATUS_COPY[status] || STATUS_COPY.pending_review
  const isRejected = status === 'rejected'

  return (
    <div className="customer-dashboard-shell customer-status-shell">
      <div className="dashboard-inner">
        <section className="welcome-banner customer-status-banner">
          <div className="welcome-brand">
            <div className={`application-status-mark${isRejected ? ' rejected' : ''}`}><Icon name={copy.icon} /></div>
            <div className="welcome-brand-tagline">Play4Perks</div>
          </div>
          <div className="welcome-copy">
            <h1>{isRejected ? copy.title : <>Welcome, <span className="gold-name">{application?.name || 'Player'}</span>!</>}</h1>
            <p>{isRejected ? 'Review your application status and resubmit with updated details.' : 'Your application is in the review queue.'}</p>
          </div>
          <div className="welcome-art" aria-hidden="true">
            <img src={welcomeBannerArt} alt="" className="welcome-game-art" />
          </div>
        </section>

        <section className="application-status-layout">
          <div className="application-status-panel panel-card">
            <div className="application-status-heading">
              <span className={`application-status-icon${isRejected ? ' rejected' : ''}`}><Icon name={copy.icon} /></span>
              <span className={`application-status-label${isRejected ? ' rejected' : ''}`}>{isRejected ? 'Application update' : 'Application status'}</span>
            </div>
            <h2>{copy.title}</h2>
            <p className="application-status-copy">{copy.body}</p>
            <div className={`application-progress${isRejected ? ' rejected' : ''}`}>
              <div className="application-progress-step complete">
                <span className="application-progress-marker"><Icon name="check" /></span>
                <span>Submitted</span>
              </div>
              <span className="application-progress-line" />
              <div className={`application-progress-step${isRejected ? ' complete' : ' current'}`}>
                <span className="application-progress-marker"><Icon name={isRejected ? 'check' : 'pending'} /></span>
                <span>Staff review</span>
              </div>
              <span className="application-progress-line" />
              <div className={`application-progress-step${isRejected ? ' current' : ''}`}>
                <span className="application-progress-marker"><Icon name={isRejected ? 'info' : 'user'} /></span>
                <span>{isRejected ? 'Update application' : 'Account approval'}</span>
              </div>
            </div>
            {isRejected && <Link to="/signup" className="primary-btn">Resubmit Application</Link>}
          </div>

          <aside className="application-next-panel">
            <span className="application-next-kicker">{isRejected ? 'Next step' : 'While you wait'}</span>
            <h3>{isRejected ? 'Update your details' : "We'll keep you posted"}</h3>
            <p>{isRejected
              ? 'You can submit a new application with corrected or updated information.'
              : "Your profile and dashboard will be available as soon as your game room's staff complete the review."}</p>
            {!isRejected && <div className="application-next-status"><Icon name="bell" /><span>Check back here for your application status</span></div>}
          </aside>
        </section>
      </div>
    </div>
  )
}

function dashboardStateFromSession(data) {
  return { loading: false, error: null, status: data.status, application: data.application, usage: { ...data.usage, period_days: data.periodDays, next_period_days: data.nextPeriodDays, tier_thresholds: data.tierThresholds || [], tier_welcome: data.tierWelcome || null, transactionTotal: data.transactionTotal }, transactions: data.transactions || [], pointsBalance: data.pointsBalance ?? null, summary: data.summary || null }
}

export function CustomerDashboard({ section = null }) {
  const navigate = useNavigate()
  // Coming back to the dashboard shows the account from the last visit straight away
  // and refreshes it quietly; the full-screen loader is only for the first load.
  const [state, setState] = useState(() => {
    const cached = recallCustomerData('session')
    return cached ? dashboardStateFromSession(cached) : { loading: true, error: null, status: null, application: null, usage: null, transactions: [] }
  })

  useEffect(() => {
    const token = localStorage.getItem('p4p_customer_token')

    if (!token) {
      setState({ loading: false, error: null, status: 'approved', application: null, usage: null, transactions: [] })
      return
    }

    fetch(config.REST_API.Customer.Session, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null)

        if (!response.ok) {
          if (response.status === 401) {
            localStorage.removeItem('p4p_customer_token')
            navigate('/login')
            return
          }
          const message = data?.message || 'Unable to load account status.'
          setState((current) => (current.loading ? { loading: false, error: message, status: null, application: null, usage: null, transactions: [] } : current))
          return
        }

        rememberCustomerData('session', data)
        setState(dashboardStateFromSession(data))
      })
      .catch(() => {
        setState((current) => (current.loading ? { loading: false, error: 'Unable to load account status.', status: null, application: null, usage: null, transactions: [] } : current))
      })
  }, [navigate])

  if (state.loading) {
    return <GlobalLoader message="Loading your account..." />
  }

  if (state.error) {
    return <div className="status-banner error">{state.error}</div>
  }

  if (state.status !== 'approved') {
    return <CustomerStatusCard status={state.status} application={state.application} />
  }

  return <CustomerApprovedDashboard application={state.application} usage={state.usage} transactions={state.transactions} pointsBalance={state.pointsBalance} summary={state.summary} section={section} />
}

export function CustomerPage({ section = null }) {
  return (
    <AppLayout route="customer">
      <CustomerDashboard section={section} />
    </AppLayout>
  )
}

function CustomerTransactions() {
  const navigate = useNavigate()
  const isCompact = useIsCompactLayout()
  const [page, setPage] = useState(1)
  const [state, setState] = useState({ loading: true, error: '', status: null, application: null, transactions: [], pagination: null })

  useEffect(() => {
    const controller = new AbortController()
    const token = localStorage.getItem('p4p_customer_token')

    fetch(`${config.REST_API.Customer.Transactions}?page=${page}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null)
        if (response.status === 401) {
          localStorage.removeItem('p4p_customer_token')
          navigate('/login')
          return
        }
        if (!response.ok) throw new Error(data?.message || 'Unable to load transactions.')
        setState({
          loading: false,
          error: '',
          status: data.status,
          application: data.application,
          transactions: data.transactions || [],
          pagination: data.pagination,
        })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState((current) => ({ ...current, loading: false, error: error.message || 'Unable to load transactions.' }))
      })

    return () => controller.abort()
  }, [navigate, page])

  if (state.loading) return <GlobalLoader message="Loading transactions..." />

  if (state.error) return <div className="status-banner error" role="alert">{state.error}</div>

  if (state.status !== 'approved') return <CustomerStatusCard status={state.status} application={state.application} />

  return (
    <div className="customer-transactions-page">
      <header className="customer-transactions-heading">
        <h1>Transactions</h1>
        <p>Review your transaction history.</p>
      </header>
      {isCompact ? (
        <CustomerRecentTransactionsList
          transactions={state.transactions}
          title="Transaction History"
          total={state.pagination?.total ?? state.transactions.length}
          showViewAll={false}
        />
      ) : (
        <CustomerTransactionsTable
          transactions={state.transactions}
          total={state.pagination?.total ?? state.transactions.length}
        />
      )}
      {state.pagination?.pageCount > 1 && (
        <nav className="customer-transactions-pagination" aria-label="Transaction pages">
          <button type="button" onClick={() => setPage((current) => current - 1)} disabled={state.pagination.page <= 1}>Previous</button>
          <span>Page {state.pagination.page} of {state.pagination.pageCount}</span>
          <button type="button" onClick={() => setPage((current) => current + 1)} disabled={state.pagination.page >= state.pagination.pageCount}>Next</button>
        </nav>
      )}
    </div>
  )
}

export function CustomerTransactionsPage() {
  return (
    <AppLayout route="customer">
      <CustomerTransactions />
    </AppLayout>
  )
}
