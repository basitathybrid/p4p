import { AskAccountBanner } from './AskAccountBanner'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import quickActionsPicture from '../../assets/gold/quick.png'
import completeProfilePicture from '../../assets/gold/complete-profile.png'
import settingsPicture from '../../assets/gold/settings.png'
import chatPicture from '../../assets/gold/chat.png'
import popularGamesPicture from '../../assets/gold/games.png'
import referFriendPicture from '../../assets/gold/refer.png'
import myProfilePicture from '../../assets/gold/profile.png'
import claimCreditPicture from '../../assets/gold/claim.png'
import cashbackPicture from '../../assets/gold/cashback.png'
import tiersPicture from '../../assets/gold/tiers.png'
import dailyMissionsPicture from '../../assets/gold/missions.png'
import birthdayPicture from '../../assets/gold/birthday.png'
import transactionsPicture from '../../assets/gold/transactions.png'
import dragonLoungePicture from '../../assets/gold/dragon.png'
import { MovingPicture } from './MovingPicture'
import { tileTurn } from '../../tileMotion'
import myDepositsPicture from '../../assets/gold/deposits.png'
import myPointsPicture from '../../assets/gold/points.png'
import cashPicture from '../../assets/gold/cash.svg'
import { PictureButton } from './PictureButton'
import { initials } from '../../initials'
import { Icon } from './Icon'
import { useAppLayout } from '../layout/AppLayout'
import { GamesHomeBanner } from './GamePanels'
import { MiniGamesBanner } from './MiniGamesBanner'
import { FeedHomeSection } from '../feed/CustomerFeed'
import { welcomeFor, welcomeName, welcomeTier, countdownFor, setupSteps, shortDate, elapsedPercent, daysLeftLabel } from '../../tierWelcome'
import { useBirthdayStatus } from '../../useBirthdayStatus'
import { MemberLabel, memberClass } from './MemberLabel'
import { DiamondCountdown } from './DiamondCountdown'
import { HomeLine } from './PushApp'
import { BonusNotice } from './BonusRules'
import { tierProgress } from '../../tierProgress'
import { ClaimRewardsButton, EarnHomeCard } from './EarnHomeCard'
import { cashValue, pointsRate } from '../../homeStats'
import { PICTURES } from './PageTitle'
import { ChampionshipHome, PromoHomeCards } from './PromoCard'
import { DailySpinHome } from './DailySpin'
import { GorillaOpening } from './GorillaOpening'
import { SetupPopup } from './SetupPopup'
import { VerifyAgainPopup } from './VerifyAgainPopup'
import { isChatLocked, isPathOn, useRoomFeatures } from '../../roomFeatures'

// Phone and tablet home screen for customers: a summary card, at most one prompt,
// tiles that scroll up and down, and "See all" for every tile at once.

const PROMPT_DISMISS_KEY = 'p4p_customer_prompt_dismissed'

function formatMoney(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

// An amount is never cut off: on phones a long one takes the picture's place too.
function StatValue({ children }) {
  return <b className={children.length > 7 ? 'is-long' : undefined}>{children}</b>
}

function formatShortPoints(points) {
  if (points >= 1000000) return `${Math.floor(points / 100000) / 10}M pts`
  if (points >= 1000) return `${Math.floor(points / 100) / 10}K pts`
  return `${points} pts`
}

function birthdayBadge(birthday) {
  if (!birthday) return null
  if (birthday.status === 'verified' && birthday.isBirthdayToday) {
    return birthday.thisYear?.status === 'given' ? { text: 'Added', tone: 'green' } : { text: 'Today', tone: 'green' }
  }
  if (birthday.status === 'pending') return { text: 'Checking', tone: 'purple' }
  if (birthday.status === 'none' || birthday.status === 'rejected') return { text: 'Set up', tone: 'gold' }
  return null
}

// `counting`: the Welcome Month countdown already lists the photo and the birthday.
function choosePrompt({ birthday, profileImage, counting }) {
  if (birthday?.status === 'verified' && birthday.isBirthdayToday) {
    return {
      id: 'birthday-today',
      icon: 'gift',
      title: 'Happy birthday! 🎉',
      text: birthday.thisYear?.status === 'given' ? 'Your birthday freeplay has been added.' : 'Your birthday freeplay is being added today.',
      action: 'View',
      to: '/customer/birthday',
    }
  }
  if (counting) return null
  if (!profileImage) {
    return {
      id: 'profile-photo',
      picture: completeProfilePicture,
      title: 'Complete your profile',
      text: 'Add a profile photo for a safer, smoother experience.',
      action: 'Add',
      to: '/customer/settings',
    }
  }
  if (birthday?.status === 'none') {
    return {
      id: 'birthday-setup',
      icon: 'gift',
      title: 'Get a free play on your birthday',
      text: 'Verify your birthday once to qualify.',
      action: 'Set up',
      to: '/customer/birthday',
    }
  }
  return null
}

// Two full rows of tiles; the rest scroll up inside, a row at a time. The slim gold bar beside
// them shows how far, since phones hide the scroll bar.
function ScrollingTiles({ count, children }) {
  const ref = useRef(null)
  const [bar, setBar] = useState(null)
  const measure = useCallback(() => {
    const box = ref.current
    if (!box) return
    const { scrollTop, clientHeight, scrollHeight } = box
    setBar(scrollHeight > clientHeight + 4 ? { height: `${(clientHeight / scrollHeight) * 100}%`, top: `${(scrollTop / scrollHeight) * 100}%` } : null)
  }, [])

  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure, count])

  return (
    <div className="cm-tiles-window">
      <nav className="cm-tiles is-scroll" id="cm-tiles" aria-label="Customer features" ref={ref} onScroll={measure}>{children}</nav>
      {bar && <span className="cm-tiles-bar" aria-hidden="true"><span style={bar} /></span>}
    </div>
  )
}

export function CustomerMobileHome({ application, usage, profileImage, pointsBalance, claim, pointsPerDollar, missions, onReload, onSpinWon, children }) {
  const { unreadChatCount } = useAppLayout()
  const { features } = useRoomFeatures('customer')
  const birthday = useBirthdayStatus(features.birthday_freeplay !== false)
  const [showAllTiles, setShowAllTiles] = useState(false)
  const [dismissedPrompt, setDismissedPrompt] = useState(() => window.sessionStorage.getItem(PROMPT_DISMISS_KEY) || '')

  const name = application?.name || ''
  const firstName = name.split(' ')[0]
  const tier = usage?.reward_tier || 'Bronze'
  const welcome = welcomeFor(usage)
  const countdown = countdownFor(usage)
  const progress = tierProgress(usage)
  const points = Number(pointsBalance || 0)
  // Points are worth money only where they can be turned into game credit.
  const creditOn = isPathOn(features, '/customer/game-credit')
  const missionsLeft = missions.filter((mission) => !mission.completed).length

  const choice = choosePrompt({ birthday, profileImage, counting: Boolean(countdown) })
  const prompt = choice && isPathOn(features, choice.to) ? choice : null
  const showPrompt = prompt && dismissedPrompt !== prompt.id

  const dismissPrompt = () => {
    window.sessionStorage.setItem(PROMPT_DISMISS_KEY, prompt.id)
    setDismissedPrompt(prompt.id)
  }

  const birthdayTileBadge = birthdayBadge(birthday)
  // Shown in this order, both when scrolling and under "See all".
  const tiles = [
    { label: 'Golden Dragon Lounge', picture: dragonLoungePicture, motion: 'dragon', to: '/customer/games/golden-dragon' },
    { label: 'Transactions', picture: transactionsPicture, motion: 'transactions', to: '/customer/transactions' },
    { label: 'Daily Missions', picture: dailyMissionsPicture, motion: 'missions', to: '/customer/missions', badge: missions.length ? (missionsLeft ? { text: `${missionsLeft} left`, tone: 'purple' } : { text: 'Done', tone: 'green' }) : null },
    { label: 'Tiers & Rewards', picture: tiersPicture, motion: 'tiers', to: '/customer/tiers' },
    // Only while a promo is on.
    ...(features.promos === true ? [{ label: 'Promos', picture: PICTURES.promos, motion: 'promos', to: '/customer/promos' }] : []),
    { label: 'Cashback', picture: cashbackPicture, motion: 'cashback', to: '/customer/cashback' },
    { label: 'Birthday Rewards', picture: birthdayPicture, motion: 'birthday', to: '/customer/birthday', badge: birthdayTileBadge, hot: birthdayTileBadge?.text === 'Today' },
    { label: 'Claim Game Credit', picture: claimCreditPicture, motion: 'claim', to: '/customer/game-credit', badge: points > 0 ? { text: formatShortPoints(points), tone: 'gold' } : null, hot: points > 0 },
    { label: 'My Profile', picture: myProfilePicture, motion: 'profile', to: '/customer/profile' },
    { label: 'Refer a Friend', picture: referFriendPicture, motion: 'refer', to: '/customer/refer' },
    { label: 'Settings', picture: settingsPicture, motion: 'settings', to: '/customer/settings' },
    { label: 'Chat With Us', picture: chatPicture, motion: 'chat', to: '/customer/chat', badge: unreadChatCount > 0 ? { text: unreadChatCount > 99 ? '99+' : String(unreadChatCount), tone: 'red' } : null },
    { label: 'Popular Games', picture: popularGamesPicture, motion: 'games', to: '/customer/games' },
  ].filter((tile) => isPathOn(features, tile.to))
  // Popular Games has its own row just above, so it is only under "See all".
  const scrollTiles = tiles.filter((tile) => tile.label !== 'Popular Games')

  const renderTile = (tile, index, shown) => tile.to === '/customer/chat' && isChatLocked(features) ? (
    <span key={tile.label} className="cm-tile is-chat-locked">
      <span className="cm-tile-badge tone-gold"><span className="chat-lock-sign">🔒 </span>Coming soon</span>
      <span className="stat-picture"><img src={tile.picture} alt="" /></span>
      <span className="cm-tile-label">{tile.label}</span>
    </span>
  ) : (
    <Link key={tile.label} to={tile.to} className={`cm-tile${tile.hot ? ' is-hot' : ''}${tile.motion === 'dragon' ? ' has-dragon' : ''}`}>
      {tile.badge && <span className={`cm-tile-badge tone-${tile.badge.tone}`}>{tile.badge.text}</span>}
      {tile.picture
        ? <MovingPicture motion={tile.motion} picture={tile.picture} turn={tileTurn(index, shown.length, showAllTiles)} />
        : <span className="cm-coin cm-tile-coin"><Icon name={tile.icon} /></span>}
      <span className="cm-tile-label">{tile.label}</span>
    </Link>
  )

  return (
    <div className="customer-mobile-home">
      <ChampionshipHome />
      <MiniGamesBanner />
      <HomeLine />
      {countdown && <DiamondCountdown planned={countdown} title={`You'll be ${welcomeTier(countdown)} in`} steps={setupSteps({ hasPhoto: profileImage, birthday })} onStart={onReload} />}
      <BonusNotice where="home" />
      <GorillaOpening />
      <SetupPopup />
      <VerifyAgainPopup />
      <DailySpinHome onWon={onSpinWon} />
      <AskAccountBanner />
      <PromoHomeCards />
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

      <GamesHomeBanner />

      <FeedHomeSection />

      <section className="cm-quick" aria-labelledby="cm-quick-title">
        <div className="cm-tiles-head">
          <h2 id="cm-quick-title" className="has-heading-picture"><span className="stat-picture heading-picture"><img src={quickActionsPicture} alt="" /></span> Quick Actions</h2>
          <button type="button" className="cm-tiles-toggle" aria-expanded={showAllTiles} aria-controls="cm-tiles" onClick={() => setShowAllTiles((value) => !value)}>
            {showAllTiles ? 'Show less' : 'See all'} <Icon name={showAllTiles ? 'chevron-up' : 'arrowRight'} />
          </button>
        </div>
        {showAllTiles ? (
          <nav className="cm-tiles" id="cm-tiles" aria-label="Customer features">{tiles.map(renderTile)}</nav>
        ) : (
          <ScrollingTiles count={scrollTiles.length}>{scrollTiles.map(renderTile)}</ScrollingTiles>
        )}
      </section>

      <div className="cm-below">{children}</div>

      {/* Reminders (profile photo, birthday) sit at the very bottom of the home page. */}
      {showPrompt && (
        <div className="cm-prompt" role="status">
          <span className={`cm-coin cm-prompt-coin${prompt.picture ? ' has-picture' : ''}`}>
            {prompt.picture ? <img src={prompt.picture} alt="" /> : <Icon name={prompt.icon} />}
          </span>
          <span className="cm-prompt-copy"><b>{prompt.title}</b><small>{prompt.text}</small></span>
          <Link to={prompt.to} className="cm-prompt-action">{prompt.action}</Link>
          <button type="button" className="cm-prompt-close" aria-label="Hide this message" onClick={dismissPrompt}><Icon name="x" /></button>
        </div>
      )}
    </div>
  )
}
