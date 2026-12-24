import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import quickActionsPicture from '../../assets/quick-actions.svg'
import completeProfilePicture from '../../assets/complete-profile.svg'
import settingsPicture from '../../assets/settings-gear.svg'
import chatPicture from '../../assets/chat-with-us.svg'
import popularGamesPicture from '../../assets/popular-games.svg'
import referFriendPicture from '../../assets/refer-friend.svg'
import myProfilePicture from '../../assets/my-profile.svg'
import claimCreditPicture from '../../assets/claim-credit.png'
import cashbackPicture from '../../assets/cashback.png'
import tiersPicture from '../../assets/tiers-rewards.svg'
import dailyMissionsPicture from '../../assets/daily-missions.png'
import birthdayPicture from '../../assets/birthday.png'
import transactionsPicture from '../../assets/transactions.png'
import dragonLoungePicture from '../../assets/dragon-lounge.svg'
import myDepositsPicture from '../../assets/my-deposits.png'
import myPointsPicture from '../../assets/my-points.png'
import myRewardsPicture from '../../assets/my-rewards.png'
import { PictureButton } from './PictureButton'
import { initials } from '../../initials'
import { Icon } from './Icon'
import { useAppLayout } from '../layout/AppLayout'
import { PopularGamesCarousel } from './PopularGamesCarousel'
import { HomeBannerCarousel } from './HomeBannerCarousel'
import { FeedHomeSection } from '../feed/CustomerFeed'
import { welcomeFor, shortDate, elapsedPercent, daysLeftLabel } from '../../tierWelcome'
import { tierProgress } from '../../tierProgress'
import { EarnHomeCard } from './EarnHomeCard'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'

// Phone and tablet home screen for customers: a summary card, at most one prompt,
// tiles that scroll up and down, and "See all" for every tile at once.

const PROMPT_DISMISS_KEY = 'p4p_customer_prompt_dismissed'

function formatMoney(value) {
  return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

function formatShortPoints(points) {
  if (points >= 1000000) return `${Math.floor(points / 100000) / 10}M pts`
  if (points >= 1000) return `${Math.floor(points / 100) / 10}K pts`
  return `${points} pts`
}

function useBirthdayStatus(enabled) {
  const [birthday, setBirthday] = useState(null)

  useEffect(() => {
    if (!enabled) {
      setBirthday(null)
      return undefined
    }
    const controller = new AbortController()
    const token = window.localStorage.getItem('p4p_customer_token')
    fetch(config.REST_API.Birthday.Me, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => { if (data) setBirthday(data) })
      .catch(() => {})
    return () => controller.abort()
  }, [enabled])

  return birthday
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

function choosePrompt({ birthday, profileImage }) {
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

export function CustomerMobileHome({ application, usage, profileImage, pointsBalance, rewardsEarned, missions, children }) {
  const { unreadChatCount } = useAppLayout()
  const { features } = useRoomFeatures('customer')
  const birthday = useBirthdayStatus(features.birthday_freeplay !== false)
  const [showAllTiles, setShowAllTiles] = useState(false)
  const [dismissedPrompt, setDismissedPrompt] = useState(() => window.sessionStorage.getItem(PROMPT_DISMISS_KEY) || '')

  const name = application?.name || ''
  const firstName = name.split(' ')[0]
  const tier = usage?.reward_tier || 'Bronze'
  const welcome = welcomeFor(usage)
  const progress = tierProgress(usage)
  const points = Number(pointsBalance || 0)
  const missionsLeft = missions.filter((mission) => !mission.completed).length

  const choice = choosePrompt({ birthday, profileImage })
  const prompt = choice && isPathOn(features, choice.to) ? choice : null
  const showPrompt = prompt && dismissedPrompt !== prompt.id

  const dismissPrompt = () => {
    window.sessionStorage.setItem(PROMPT_DISMISS_KEY, prompt.id)
    setDismissedPrompt(prompt.id)
  }

  const birthdayTileBadge = birthdayBadge(birthday)
  // Shown in this order, both when scrolling and under "See all".
  // Bonus & Promos (/customer/promos) is left out for now; desktop still shows its card.
  const tiles = [
    { label: 'Golden Dragon Lounge', picture: dragonLoungePicture, to: '/customer/games/golden-dragon' },
    { label: 'Transactions', picture: transactionsPicture, to: '/customer/transactions' },
    { label: 'Daily Missions', picture: dailyMissionsPicture, pictureFit: ' is-wide', to: '/customer/missions', badge: missions.length ? (missionsLeft ? { text: `${missionsLeft} left`, tone: 'purple' } : { text: 'Done', tone: 'green' }) : null },
    { label: 'Tiers & Rewards', picture: tiersPicture, pictureFit: ' is-wide', to: '/customer/tiers' },
    { label: 'Cashback', picture: cashbackPicture, pictureFit: ' is-wide', to: '/customer/cashback' },
    { label: 'Birthday Freeplay', picture: birthdayPicture, pictureFit: ' is-wide', to: '/customer/birthday', badge: birthdayTileBadge, hot: birthdayTileBadge?.text === 'Today' },
    { label: 'Claim Game Credit', picture: claimCreditPicture, pictureFit: ' is-wide', to: '/customer/game-credit', badge: points > 0 ? { text: formatShortPoints(points), tone: 'gold' } : null, hot: points > 0 },
    { label: 'My Profile', picture: myProfilePicture, pictureFit: ' is-wide', to: '/customer/profile' },
    { label: 'Refer a Friend', picture: referFriendPicture, pictureFit: ' is-wide', to: '/customer/refer' },
    { label: 'Settings', picture: settingsPicture, pictureFit: ' is-wide', to: '/customer/settings' },
    { label: 'Chat With Us', picture: chatPicture, pictureFit: ' is-wide', to: '/customer/chat', badge: unreadChatCount > 0 ? { text: unreadChatCount > 99 ? '99+' : String(unreadChatCount), tone: 'red' } : null },
    { label: 'Popular Games', picture: popularGamesPicture, pictureFit: ' is-wide', to: '/customer/games' },
  ].filter((tile) => isPathOn(features, tile.to))
  // Popular Games has its own row just above, so it is only under "See all".
  const scrollTiles = tiles.filter((tile) => tile.label !== 'Popular Games')

  const renderTile = (tile) => (
    <Link key={tile.label} to={tile.to} className={`cm-tile${tile.hot ? ' is-hot' : ''}`}>
      {tile.badge && <span className={`cm-tile-badge tone-${tile.badge.tone}`}>{tile.badge.text}</span>}
      {tile.picture
        ? <span className={`stat-picture is-tile${tile.pictureFit || ''}`}><img src={tile.picture} alt="" /></span>
        : <span className="cm-coin cm-tile-coin"><Icon name={tile.icon} /></span>}
      <span className="cm-tile-label">{tile.label}</span>
    </Link>
  )

  return (
    <div className="customer-mobile-home">
      <HomeBannerCarousel />
      <section className={`cm-summary${welcome ? ' is-welcome' : ''}`} aria-label="Your membership">
        <div className="cm-summary-top">
          <PictureButton hasPicture={Boolean(profileImage)} className="cm-summary-photo">
            {profileImage ? <img src={profileImage} alt="" /> : initials(name)}
          </PictureButton>
          <Link to="/customer/tiers" className="cm-summary-who" aria-label="See your tier and rewards">
          <span className="cm-summary-name">
            <strong>{firstName ? `Hi, ${firstName}! 👋` : 'Welcome back! 👋'}</strong>
            <span className={`cm-member${welcome ? ' is-welcome' : ''}`}><Icon name="star" /> {welcome ? 'Diamond Member · Welcome Month' : `${tier} Member`}</span>
          </span>
          <Icon name="chevron" className="cm-summary-chevron" />
          </Link>
        </div>
        <EarnHomeCard usage={usage} />
        <Link to="/customer/tiers" className="cm-summary-more">
          <span className="cm-summary-stats">
            <span className="cm-stat">
              <span className="stat-picture"><img src={myPointsPicture} alt="" /></span>
              <span><small>My Points</small><b>{pointsBalance === null || pointsBalance === undefined ? '—' : points.toLocaleString('en-US')}</b></span>
            </span>
            <span className="cm-stat">
              <span className="stat-picture is-gift"><img src={myRewardsPicture} alt="" /></span>
              <span><small>Rewards</small><b>{rewardsEarned === undefined ? '—' : formatMoney(rewardsEarned)}</b></span>
            </span>
            <span className="cm-stat">
              <span className="stat-picture"><img src={myDepositsPicture} alt="" /></span>
              <span><small>Deposits</small><b>{formatMoney(progress.volume)}</b></span>
            </span>
          </span>
          {welcome && (
            <span className="cm-tier cm-welcome">
              <span className="cm-tier-row">
                <span>Welcome Month ends {shortDate(welcome.endsOn)}</span>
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

      <FeedHomeSection />

      <PopularGamesCarousel />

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
