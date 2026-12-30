import { AskAccountBanner } from '../ui/AskAccountBanner'
import { useEffect, useLayoutEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import config from '../../config'
import { useProfilePicture } from '../../useProfilePicture'
import welcomeBannerArt from '../../assets/play4perks-banner-art.png'
import { welcomeFor, welcomeTier, countdownFor, setupSteps, shortDate, elapsedPercent, daysLeftLabel, afterWelcomeText } from '../../tierWelcome'
import { useBirthdayStatus } from '../../useBirthdayStatus'
import { DiamondCountdown } from '../ui/DiamondCountdown'
import { installKnown } from '../../installApp'
import { loadPush } from '../../pushApp'
import { HomeLine } from '../ui/PushApp'
import { BonusNotice } from '../ui/BonusRules'
import { PerkPass } from '../ui/PerkPass'
import { MemberLabel, memberClass } from '../ui/MemberLabel'
import { tierProgress } from '../../tierProgress'
import { useMyCashback } from './Cashback'
import myDepositsPicture from '../../assets/gold/deposits.png'
import myPointsPicture from '../../assets/gold/points.png'
import myRewardsPicture from '../../assets/gold/rewards.png'
import { ClaimRewardsButton, EarnHomeCard } from '../ui/EarnHomeCard'
import { ChampionshipHome, PromoHomeCards } from '../ui/PromoCard'
import { DailySpinHome } from '../ui/DailySpin'
import { GorillaOpening } from '../ui/GorillaOpening'
import { SetupPopup } from '../ui/SetupPopup'
import { VerifyAgainPopup } from '../ui/VerifyAgainPopup'
import { PictureButton } from '../ui/PictureButton'
import { initials } from '../../initials'
import { AppLayout, useAppLayout, useIsCompactLayout } from '../layout/AppLayout'
import { CustomerMobileHome } from '../ui/CustomerMobileHome'
import { PopularGamesCarousel } from '../ui/PopularGamesCarousel'
import { MissionCarousel } from '../ui/MissionCarousel'
import { FeedHomeSection } from '../feed/CustomerFeed'
import { Icon, StatusBadge } from '../ui/Icon'
import { GlobalLoader } from '../ui/GlobalLoader'
import { transactionsState } from '../../warmUp'
import AnonymousSupportWidget from '../ui/AnonymousSupportWidget'
import { EASTERN_TIME_ZONE } from '../../easternTime'
import { POINTS_CHANGED_EVENT } from '../../gameCreditEvents'
import { compareMissions, missionStatus } from '../../missionDisplay'
import { TierGuide, TierOverview } from '../ui/TierOverview'
import { TierPicture } from '../ui/TierPicture'
import { MissionIcon, MissionTitle } from '../ui/MissionIcon'
import dailyMissionsPicture from '../../assets/gold/missions.png'
import referFriendPicture from '../../assets/gold/refer.png'
import completeProfilePicture from '../../assets/gold/complete-profile.png'
import { recallCustomerData, rememberCustomerData } from '../../customerCache'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { buildHomeStats } from '../../homeStats'
import { PageTitle, TilePicture } from '../ui/PageTitle'
import { useRefreshes } from '../../live'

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

function TierSection({ usage, children }) {
  const { features } = useRoomFeatures('customer')
  const { data } = useMyCashback(features.cashback === true)
  const cashback = data?.enabled ? data.current : null
  const rates = Object.fromEntries((cashback?.steps || []).map((step) => [step.tier, step.rate]))
  return (
    <>
      <TierOverview usage={usage} rates={rates} />
      {children}
      <TierGuide usage={usage} cashback={cashback} rates={rates} loungeOn={isOn(features, 'game_lounge')} />
    </>
  )
}

function CustomerOverview({ application, usage, profileImage }) {
  const tier = usage?.reward_tier || 'Bronze'
  const welcome = welcomeFor(usage)
  const earnedTier = welcome ? welcome.earnedTier : tier
  const progress = tierProgress(usage)
  // During Welcome Month the text above the bar already says what happens next.
  const lastsNote = welcome ? '' : ` ${progress.periodText}`
  const profileName = application?.name || ''
  const avatarText = initials(profileName, '')

  return (
    <div className="customer-overview">
      <div className="profile-summary-card panel-card">
        <div className="profile-summary-heading">
          <div className="profile-summary-heading-title">
            <TilePicture name="profile" className="heading-picture" />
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

      <div className="verification-card panel-card">
        <div className="verification-heading">
          <div className="verification-heading-title">
            <span className="verification-heading-icon"><Icon name="shield" /></span>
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

      <div className="tier-card panel-card">
        <div className="verification-heading">
          <div className="verification-heading-title">
            <span className="verification-heading-icon"><Icon name="crown" /></span>
            <h3>Current Tier</h3>
          </div>
          <Link to="/customer/tiers" className="profile-summary-view-button">View Tiers <span>→</span></Link>
        </div>
        <TierPicture tier={tier} className="is-home" />
        <div className="tier-title">{tier}</div>
        {welcome ? (
          <div className="tier-welcome">
            <span className="tier-welcome-pill">{welcome.name || 'Diamond Welcome Month'} · until {welcome.endsOnLabel}</span>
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
      </div>
    </div>
  )
}

function CustomerTransactionsTable({ transactions, total, showViewAll = false }) {
  return (
    <div className="panel-card transactions-card">
      <div className="panel-header">
        <h3 className="has-heading-picture">{showViewAll && <TilePicture name="transactions" className="heading-picture" />}{showViewAll ? 'Recent Transactions' : 'Transaction History'} <span className="transaction-count">({total} total)</span></h3>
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
        <h3 className="has-heading-picture">{showViewAll && <TilePicture name="transactions" className="heading-picture" />}{title}{total !== null && <> <span className="transaction-count">({total} total)</span></>}</h3>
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
}

function DesktopCountdown({ planned, profileImage, onReload }) {
  const { features } = useRoomFeatures('customer')
  const birthday = useBirthdayStatus(features.birthday_freeplay === true)
  return <DiamondCountdown planned={planned} title={`You'll be ${welcomeTier(planned)} in`} steps={setupSteps({ hasPhoto: profileImage, birthday })} onStart={onReload} />
}

function CustomerApprovedDashboard({ application, usage, transactions, pointsBalance = null, summary = null, section = null, onReload }) {
  const isCompact = useIsCompactLayout()
  const welcome = welcomeFor(usage)
  const countdown = countdownFor(usage)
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
  const refreshes = useRefreshes()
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
  }, [missionsReload, missionsOn, refreshes])

  const pointsNow = missionState.pointsBalance ?? pointsBalance
  // After a Daily Spin: the balance above comes with the missions, the rest with the account.
  const onSpinWon = () => { setMissionsReload((count) => count + 1); onReload() }
  // The same after winning a comment reward in the feed box on this page.
  useEffect(() => {
    const changed = () => { setMissionsReload((count) => count + 1); onReload() }
    window.addEventListener(POINTS_CHANGED_EVENT, changed)
    return () => window.removeEventListener(POINTS_CHANGED_EVENT, changed)
  }, [onReload])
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
            <article className={`dashboard-mission-row${mission.completed ? ' complete' : ''}${mission.link ? ' has-mission-link' : ''}`} key={mission.id}>
              <MissionIcon mission={mission} className="dashboard-mission-icon" />
              <div className="dashboard-mission-copy">
                <MissionTitle mission={mission} />
                <p>{mission.description}</p>
              </div>
              <div className="dashboard-mission-progress">
                <div className="dashboard-mission-progress-label"><span>{progress} / {target}{mission.missionType === 'Login Streak' ? ' days' : ''}</span><strong>{Math.round(percent)}%</strong></div>
                <div className="dashboard-mission-progress-track" role="progressbar" aria-label={`${mission.title} progress`} aria-valuemin="0" aria-valuemax={target} aria-valuenow={Math.min(progress, target)}>
                  <span style={{ width: `${percent}%` }} />
                </div>
              </div>
              <span className="dashboard-mission-status">{missionStatus(mission)}</span>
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
                ? <span className="stat-picture is-large"><img src={STAT_PICTURES[stat.key]} alt="" /></span>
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
          <p>Invite friends and earn rewards.</p>
        </div>
        <Link to="/customer/refer" className="cta-action">Invite Now →</Link>
      </div>}
    </section>
  )

  if (section) {
    return (
      <div className={`customer-dashboard-shell customer-section-page${section === 'tiers' ? ' customer-tiers-page' : ''}`}>
        <div className="dashboard-inner">
          <PageTitle picture={section} title={SECTION_TITLES[section]} />
          {section === 'profile' && <PerkPass application={application} tier={usage?.reward_tier || 'Bronze'} profileImage={profileImage} />}
          {section === 'tiers' && (
            <TierSection usage={usage}>{statsSection}</TierSection>
          )}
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
          pointsPerDollar={summary?.pointsPerDollar}
          claim={summary?.claim}
          missions={missionState.missions}
          onReload={onReload}
          onSpinWon={onSpinWon}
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
        <ChampionshipHome />
        <HomeLine />
        {countdown && <DesktopCountdown planned={countdown} profileImage={profileImage} onReload={onReload} />}
        <BonusNotice where="home" />
        <GorillaOpening />
        <SetupPopup />
        <VerifyAgainPopup />
        <DailySpinHome onWon={onSpinWon} />
        <AskAccountBanner />
        <PromoHomeCards />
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
            <ClaimRewardsButton claim={summary?.claim} />
          </div>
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

function CustomerStatusCard({ status, application, usage = null, onReload }) {
  const countdown = status === 'pending_review' ? countdownFor(usage) : null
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

        {countdown && <DiamondCountdown planned={countdown} title={`${welcomeTier(countdown)} starts in`} note={`Your account is being checked. Once it is approved, you will be ${welcomeTier(countdown)} too.`} onStart={onReload} />}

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

  // Bumped when the Welcome Month countdown runs out, to load the account again.
  const [reloads, setReloads] = useState(0)
  const reload = () => setReloads((count) => count + 1)
  const refreshes = useRefreshes()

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
            if (data?.code === 'NUMBER_CHANGED') window.sessionStorage.setItem('p4p_login_notice', data.message)
            localStorage.removeItem('p4p_customer_token')
            navigate('/login')
            return
          }
          const message = data?.message || 'Unable to load account status.'
          setState((current) => (current.loading ? { loading: false, error: message, status: null, application: null, usage: null, transactions: [] } : current))
          return
        }

        rememberCustomerData('session', data)
        installKnown(data.homeScreen, data.homeScreenOpened)
        if (data.status === 'approved') loadPush()
        setState(dashboardStateFromSession(data))
      })
      .catch(() => {
        setState((current) => (current.loading ? { loading: false, error: 'Unable to load account status.', status: null, application: null, usage: null, transactions: [] } : current))
      })
  }, [navigate, reloads, refreshes])

  // The banner at the top belongs to the page's frame, which can't know this by itself.
  const { setHomeBanner } = useAppLayout()
  useLayoutEffect(() => {
    if (!state.loading) setHomeBanner(!state.error && state.status === 'approved')
  }, [setHomeBanner, state.loading, state.error, state.status])

  if (state.loading) {
    return <GlobalLoader message="Loading your account..." />
  }

  if (state.error) {
    return <div className="status-banner error">{state.error}</div>
  }

  if (state.status !== 'approved') {
    return <CustomerStatusCard status={state.status} application={state.application} usage={state.usage} onReload={reload} />
  }

  return <CustomerApprovedDashboard application={state.application} usage={state.usage} transactions={state.transactions} pointsBalance={state.pointsBalance} summary={state.summary} section={section} onReload={reload} />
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
  const refreshes = useRefreshes()
  // The first page is remembered, so coming back shows it at once.
  const [state, setState] = useState(() => recallCustomerData('transactions') || { loading: true, error: '', status: null, application: null, transactions: [], pagination: null })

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
          if (data?.code === 'NUMBER_CHANGED') window.sessionStorage.setItem('p4p_login_notice', data.message)
          localStorage.removeItem('p4p_customer_token')
          navigate('/login')
          return
        }
        if (!response.ok) throw new Error(data?.message || 'Unable to load transactions.')
        const next = transactionsState(data)
        if (page === 1) rememberCustomerData('transactions', next)
        setState(next)
      })
      .catch((error) => {
        // Keep the remembered list if only the refresh failed.
        if (!controller.signal.aborted) setState((current) => (page === 1 && !current.loading && !current.error ? current : { ...current, loading: false, error: error.message || 'Unable to load transactions.' }))
      })

    return () => controller.abort()
  }, [navigate, page, refreshes])

  if (state.loading) return <GlobalLoader message="Loading transactions..." />

  if (state.error) return <div className="status-banner error" role="alert">{state.error}</div>

  if (state.status !== 'approved') return <CustomerStatusCard status={state.status} application={state.application} />

  return (
    <div className="customer-transactions-page">
      <PageTitle picture="transactions" title="Transactions" />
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
