import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { Icon } from './Icon'
import { useAppLayout } from '../layout/AppLayout'
import { POPULAR_GAMES } from '../../data/popularGames'
import { HomeBannerCarousel } from './HomeBannerCarousel'
import { FeedHomeSection } from '../feed/CustomerFeed'
import { welcomeFor, shortDate, elapsedPercent, daysLeftLabel } from '../../tierWelcome'
import { trackEvent } from '../../analytics'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'

// Phone and tablet home screen for customers: a summary card, at most one prompt,
// six main tiles, and "See all" for a tile for every customer feature.

const PROMPT_DISMISS_KEY = 'p4p_customer_prompt_dismissed'

// The tiles shown before "See all" is tapped, in this order.
const MAIN_TILES = ['Golden Dragon Lounge', 'Transactions', 'Birthday Freeplay', 'My Profile', 'Refer a Friend', 'Settings']

// Swipeable popular games: arrows and dots move one column at a time. Phones show two rows
// (four games in view), tablets one row; the CSS decides.
function PopularGamesStrip() {
  const trackRef = useRef(null)
  const [first, setFirst] = useState(0)
  const [atEnd, setAtEnd] = useState(false)
  // How many scroll stops there are: one per column, less the ones already in view.
  const [stops, setStops] = useState(1)

  function step() {
    const track = trackRef.current
    const tile = track?.firstElementChild
    if (!tile) return 0
    return tile.getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap || 0)
  }

  function onScroll() {
    const track = trackRef.current
    if (!track) return
    const width = step()
    if (width) {
      setFirst(Math.round(track.scrollLeft / width))
      const gap = parseFloat(getComputedStyle(track).columnGap || 0)
      const columns = Math.round((track.scrollWidth + gap) / width)
      setStops(Math.max(1, columns - Math.floor((track.clientWidth + gap + 1) / width) + 1))
    }
    setAtEnd(track.scrollLeft + track.clientWidth >= track.scrollWidth - 4)
  }

  useEffect(() => {
    onScroll()
    window.addEventListener('resize', onScroll)
    return () => window.removeEventListener('resize', onScroll)
  }, [])

  function goTo(index) {
    const track = trackRef.current
    if (!track) return
    const target = Math.max(0, Math.min(stops - 1, index))
    track.scrollTo({ left: target * step(), behavior: 'smooth' })
  }

  return (
    <section className="cm-games" aria-labelledby="cm-games-title">
      <div className="cm-games-head">
        <h2 id="cm-games-title"><Icon name="gamepad" /> Popular Games</h2>
        <Link to="/customer/games" className="cm-games-all">View All <Icon name="arrowRight" /></Link>
      </div>
      <div className="cm-games-body">
        <div className="cm-games-track" ref={trackRef} onScroll={onScroll}>
          {POPULAR_GAMES.map((game, index) => {
            const inner = (<><span className="game-logo-art"><img src={game.image} alt="" /></span><span className="game-logo-name">{game.name}</span></>)
            // On phones each screen of four reads left to right, then down.
            const place = { '--game-column': Math.floor(index / 4) * 2 + (index % 2) + 1, '--game-row': Math.floor((index % 4) / 2) + 1 }
            return game.slug ? (
              <Link key={game.name} to={`/customer/games/${game.slug}`} className="game-logo cm-game" style={place}>{inner}</Link>
            ) : (
              <a key={game.name} href={game.url} target="_blank" rel="noopener noreferrer" className="game-logo cm-game" style={place} onClick={() => trackEvent('open_game', { game_name: game.name, where: 'external' })}>{inner}</a>
            )
          })}
        </div>
        {first > 0 && (
          <button type="button" className="cm-games-arrow is-prev" aria-label="Previous games" onClick={() => goTo(first - 1)}><Icon name="chevron-left" /></button>
        )}
        {!atEnd && (
          <button type="button" className="cm-games-arrow is-next" aria-label="More games" onClick={() => goTo(first + 1)}><Icon name="chevron" /></button>
        )}
      </div>
      <div className="cm-games-dots">
        {stops > 1 && Array.from({ length: stops }, (_, index) => (
          <button
            key={index}
            type="button"
            className={index === Math.min(first, stops - 1) ? 'is-active' : ''}
            aria-label={`Show games, position ${index + 1} of ${stops}`}
            aria-current={index === Math.min(first, stops - 1) ? 'true' : undefined}
            onClick={() => goTo(index)}
          />
        ))}
      </div>
    </section>
  )
}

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
      icon: 'edit',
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

export function CustomerMobileHome({ application, usage, profileImage, pointsBalance, rewardsEarned, missions, children }) {
  const { unreadChatCount } = useAppLayout()
  const { features } = useRoomFeatures('customer')
  const birthday = useBirthdayStatus(features.birthday_freeplay !== false)
  const [showAllTiles, setShowAllTiles] = useState(false)
  const [dismissedPrompt, setDismissedPrompt] = useState(() => window.sessionStorage.getItem(PROMPT_DISMISS_KEY) || '')

  const name = application?.name || ''
  const firstName = name.split(' ')[0]
  const initials = name.split(' ').map((part) => part[0]).slice(0, 2).join('') || '?'
  const tier = usage?.reward_tier || 'Bronze'
  const welcome = welcomeFor(usage)
  const lifetimeVolume = Number(usage?.lifetime_transaction_volume || 0)
  const thresholds = usage?.tier_thresholds || []
  const nextTier = thresholds.find((threshold) => Number(threshold.minimum) > lifetimeVolume)
  const currentTierMinimum = Number(thresholds.find((threshold) => threshold.name === (usage?.original_reward_tier || tier))?.minimum || 0)
  const tierPercent = nextTier
    ? Math.min(100, Math.max(0, ((lifetimeVolume - currentTierMinimum) / (Number(nextTier.minimum) - currentTierMinimum)) * 100))
    : 100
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
  const tiles = [
    { label: 'Popular Games', icon: 'gamepad', to: '/customer/games' },
    { label: 'Golden Dragon Lounge', icon: 'crown', to: '/customer/games/golden-dragon' },
    { label: 'Claim Game Credit', icon: 'coins', to: '/customer/game-credit', badge: points > 0 ? { text: formatShortPoints(points), tone: 'gold' } : null, hot: points > 0 },
    { label: 'Daily Missions', icon: 'spark', to: '/customer/missions', badge: missions.length ? (missionsLeft ? { text: `${missionsLeft} left`, tone: 'purple' } : { text: 'Done', tone: 'green' }) : null },
    { label: 'Transactions', icon: 'history', to: '/customer/transactions' },
    { label: 'Birthday Freeplay', icon: 'gift', to: '/customer/birthday', badge: birthdayTileBadge, hot: birthdayTileBadge?.text === 'Today' },
    { label: 'Chat With Us', icon: 'headset', to: '/customer/chat', badge: unreadChatCount > 0 ? { text: unreadChatCount > 99 ? '99+' : String(unreadChatCount), tone: 'red' } : null },
    { label: 'My Profile', icon: 'user', to: '/customer/profile' },
    { label: 'Tiers & Rewards', icon: 'trophy', to: '/customer/tiers' },
    { label: 'Bonus & Promos', icon: 'star', to: '/customer/promos' },
    { label: 'Refer a Friend', icon: 'users', to: '/customer/refer' },
    { label: 'Settings', icon: 'settings', to: '/customer/settings' },
  ].filter((tile) => isPathOn(features, tile.to))
  // The six main tiles; when the room has one of them switched off, the next tile fills in.
  const mainTiles = [
    ...MAIN_TILES.map((label) => tiles.find((tile) => tile.label === label)).filter(Boolean),
    ...tiles.filter((tile) => !MAIN_TILES.includes(tile.label)),
  ].slice(0, MAIN_TILES.length)

  return (
    <div className="customer-mobile-home">
      <HomeBannerCarousel />
      <Link to="/customer/tiers" className={`cm-summary${welcome ? ' is-welcome' : ''}`} aria-label="See your tier and rewards">
        <div className="cm-summary-top">
          <span className="cm-summary-photo">
            {profileImage ? <img src={profileImage} alt="" /> : initials}
          </span>
          <span className="cm-summary-name">
            <strong>{firstName ? `Hi, ${firstName}! 👋` : 'Welcome back! 👋'}</strong>
            <span className={`cm-member${welcome ? ' is-welcome' : ''}`}><Icon name="star" /> {welcome ? 'Diamond Member · Welcome Month' : `${tier} Member`}</span>
          </span>
          <Icon name="chevron" className="cm-summary-chevron" />
        </div>
        <div className="cm-summary-stats">
          <span className="cm-stat">
            <span className="cm-coin"><Icon name="coins" /></span>
            <span><small>My Points</small><b className="gold">{pointsBalance === null || pointsBalance === undefined ? '—' : points.toLocaleString('en-US')}</b></span>
          </span>
          <span className="cm-stat">
            <span className="cm-coin"><Icon name="trophy" /></span>
            <span><small>Rewards</small><b>{rewardsEarned === undefined ? '—' : formatMoney(rewardsEarned)}</b></span>
          </span>
          <span className="cm-stat">
            <span className="cm-coin"><Icon name="table" /></span>
            <span><small>Volume</small><b>{formatMoney(lifetimeVolume)}</b></span>
          </span>
        </div>
        {welcome && (
          <span className="cm-tier cm-welcome">
            <span className="cm-tier-row">
              <span>Welcome Month ends {shortDate(welcome.endsOn)}</span>
              <b>{daysLeftLabel(welcome)}</b>
            </span>
            <span className="cm-tier-track"><span style={{ width: `${Math.max(3, elapsedPercent(welcome))}%` }} /></span>
            <span className="cm-welcome-earned">
              Your earned tier: <b>{welcome.earnedTier}</b>
              {nextTier ? ` · ${formatMoney(Math.max(0, Number(nextTier.minimum) - lifetimeVolume))} to ${nextTier.name}` : ' · top tier'}
            </span>
          </span>
        )}
        {!usage?.tier_override && !welcome && (
          <span className="cm-tier">
            <span className="cm-tier-row">
              <span>{nextTier ? `${tier} → ${nextTier.name}` : `${tier} · top tier`}</span>
              <b>{nextTier ? `${formatMoney(Math.max(0, Number(nextTier.minimum) - lifetimeVolume))} to go` : 'Top tier reached'}</b>
            </span>
            <span className="cm-tier-track"><span style={{ width: `${tierPercent}%` }} /></span>
          </span>
        )}
      </Link>

      <FeedHomeSection />

      <PopularGamesStrip />

      <div className="cm-tiles-head">
        <h2>Quick Actions</h2>
        <button type="button" className="cm-tiles-toggle" aria-expanded={showAllTiles} aria-controls="cm-tiles" onClick={() => setShowAllTiles((value) => !value)}>
          {showAllTiles ? 'Show less' : 'See all'} <Icon name={showAllTiles ? 'chevron-up' : 'arrowRight'} />
        </button>
      </div>
      <nav className={`cm-tiles${showAllTiles ? '' : ' is-main'}`} id="cm-tiles" aria-label="Customer features">
        {(showAllTiles ? tiles : mainTiles).map((tile) => (
          <Link key={tile.label} to={tile.to} className={`cm-tile${tile.hot ? ' is-hot' : ''}`}>
            {tile.badge && <span className={`cm-tile-badge tone-${tile.badge.tone}`}>{tile.badge.text}</span>}
            <span className="cm-coin cm-tile-coin"><Icon name={tile.icon} /></span>
            <span className="cm-tile-label">{tile.label}</span>
          </Link>
        ))}
      </nav>

      <div className="cm-below">{children}</div>

      {/* Reminders (profile photo, birthday) sit at the very bottom of the home page. */}
      {showPrompt && (
        <div className="cm-prompt" role="status">
          <span className="cm-coin cm-prompt-coin"><Icon name={prompt.icon} /></span>
          <span className="cm-prompt-copy"><b>{prompt.title}</b><small>{prompt.text}</small></span>
          <Link to={prompt.to} className="cm-prompt-action">{prompt.action}</Link>
          <button type="button" className="cm-prompt-close" aria-label="Hide this message" onClick={dismissPrompt}><Icon name="x" /></button>
        </div>
      )}
    </div>
  )
}
