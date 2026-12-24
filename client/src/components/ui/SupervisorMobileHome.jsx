import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { useAppLayout } from '../layout/AppLayout'
import { FeedHomeSection } from '../feed/CustomerFeed'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'

// Phone and tablet home screen for supervisors: a stat strip and a grid of feature tiles.
export const SUPERVISOR_HOME_TILES = [
  { label: 'Home', icon: 'home', to: '/supervisor', tone: 'home', current: true },
  { label: 'Members Approval', icon: 'pending', to: '/supervisor/approvals', tone: 'blue' },
  { label: 'Player Details', icon: 'users', to: '/supervisor/customers', tone: 'cyan' },
  { label: 'All Transactions', icon: 'money', to: '/supervisor/transactions', tone: 'green' },
  { label: 'P3M Manual Upload', icon: 'upload', to: '/supervisor/uploads', tone: 'purple' },
  { label: 'Tier Configuration', icon: 'tier-config', to: '/supervisor/tiers', tone: 'gold' },
  { label: 'Home Banners', icon: 'image', to: '/supervisor/banners', tone: 'purple', masterOnly: true },
  { label: 'Community Feed', icon: 'feed', to: '/supervisor/community', tone: 'gold' },
  { label: 'Daily Missions', icon: 'spark', to: '/supervisor/missions', tone: 'gold' },
  { label: 'Game Credit Requests', icon: 'gamepad', to: '/supervisor/game-credit?tab=requests', tone: 'green' },
  { label: 'Game Credit Configuration', icon: 'coins', to: '/supervisor/game-credit?tab=configuration', tone: 'gold' },
  { label: 'Cashback', icon: 'money', to: '/supervisor/cashback', tone: 'green', badge: 'cashback' },
  { label: 'Audit Logs', icon: 'audit', to: '/supervisor/audit-logs', tone: 'orange' },
  { label: 'Support Chat', icon: 'headset', to: '/supervisor/chat', tone: 'cyan', badge: 'chat' },
  { label: 'Lounge Reports', icon: 'alert', to: '/supervisor/lounge-reports', tone: 'orange' },
  { label: 'ID Verifications', icon: 'shield', to: '/supervisor/id-verifications', tone: 'blue' },
  { label: 'Birthday Freeplay', icon: 'gift', to: '/supervisor/birthday-freeplay', tone: 'pink' },
  { label: 'Refer a Friend', icon: 'heart', to: '/supervisor/referrals', tone: 'purple' },
  { label: 'Staff', icon: 'users', to: '/supervisor/staff', tone: 'blue', masterOnly: true },
  { label: 'Game Room Features', icon: 'toggles', to: '/supervisor/features', tone: 'purple', ownerOnly: true },
  { label: 'PayFe Sync', icon: 'refresh', to: '/supervisor/payfe-sync', tone: 'green', ownerOnly: true },
  { label: 'Settings', icon: 'settings', to: '/supervisor/settings', tone: 'slate' },
]

// Icons for the two stats, in the order of roles.supervisor.stats.
const STAT_ICONS = ['user', 'check']

export function SupervisorMobileHome({ stats }) {
  const { unreadChatCount, cashbackWaiting } = useAppLayout()
  const isMaster = useIsMasterSupervisor()
  const { features, platformOwner } = useRoomFeatures('supervisor')

  return (
    <div className="supervisor-mobile-home">
      <h1 className="sr-only">Supervisor home</h1>
      <section className="supervisor-mobile-stats has-two" aria-label="Players at a glance">
        {stats.map((item, index) => (
          <Link key={item.title} to={item.to} className={`supervisor-mobile-stat tone-${item.tone}`}>
            <span className="supervisor-mobile-stat-icon"><Icon name={STAT_ICONS[index]} /></span>
            <span className="supervisor-mobile-stat-label">{item.title}</span>
            <strong className="supervisor-mobile-stat-value">{item.value}</strong>
          </Link>
        ))}
      </section>

      <FeedHomeSection role="supervisor" />

      <nav className="supervisor-mobile-tiles" aria-label="Supervisor features">
        {SUPERVISOR_HOME_TILES
          .filter((tile) => (!tile.masterOnly || isMaster) && (!tile.ownerOnly || platformOwner) && isPathOn(features, tile.to))
          .map((tile) => (
          <Link
            key={tile.label}
            to={tile.to}
            className={`supervisor-mobile-tile tone-${tile.tone} ${tile.current ? 'is-current' : ''}`}
            aria-current={tile.current ? 'page' : undefined}
          >
            <span className="supervisor-mobile-tile-icon"><Icon name={tile.icon} /></span>
            <span className="supervisor-mobile-tile-label">{tile.label}</span>
            {tile.badge === 'chat' && unreadChatCount > 0 && (
              <span className="supervisor-mobile-tile-badge" aria-label={`${unreadChatCount} unread chat messages`}>
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            )}
            {tile.badge === 'cashback' && cashbackWaiting > 0 && (
              <span className="supervisor-mobile-tile-badge" aria-label={`${cashbackWaiting} players with cashback to load`}>
                {cashbackWaiting > 99 ? '99+' : cashbackWaiting}
              </span>
            )}
          </Link>
        ))}
      </nav>
    </div>
  )
}

// Phone and tablet home screen for staff (basic users): the same stat strip and tiles as
// supervisors, with only the screens staff can open.
export const BASIC_HOME_TILES = [
  { label: 'Home', icon: 'home', to: '/basic-user', tone: 'home', current: true },
  { label: 'Player Details', icon: 'users', to: '/basic-user/customers', tone: 'cyan' },
  { label: 'Rewards & Tiers', icon: 'tier-config', to: '/basic-user/tiers', tone: 'gold' },
  { label: 'Game Credit Configuration', icon: 'coins', to: '/basic-user/game-credit-configuration', tone: 'gold' },
  { label: 'Daily Missions', icon: 'spark', to: '/basic-user/missions', tone: 'gold' },
  { label: 'Birthday Freeplay', icon: 'gift', to: '/basic-user/birthday-freeplay', tone: 'pink' },
  { label: 'ID Verifications', icon: 'shield', to: '/basic-user/id-verifications', tone: 'blue' },
  { label: 'Support Chat', icon: 'headset', to: '/basic-user/chat', tone: 'cyan', badge: 'chat' },
  { label: 'Settings', icon: 'settings', to: '/basic-user/settings', tone: 'slate' },
]

const BASIC_STAT_ITEMS = [
  { label: 'Approved', icon: 'user', tone: 'blue' },
  { label: 'Bronze', icon: 'trophy', tone: 'orange' },
  { label: 'Silver', icon: 'shield', tone: 'purple' },
  { label: 'Gold', icon: 'star', tone: 'green' },
  { label: 'Diamond', icon: 'diamond', tone: 'blue' },
]

export function BasicMobileHome({ stats }) {
  const { unreadChatCount } = useAppLayout()
  const { features } = useRoomFeatures('basic')

  return (
    <div className="supervisor-mobile-home">
      <h1 className="sr-only">Staff home</h1>
      <section className="supervisor-mobile-stats has-five" aria-label="Players at a glance">
        {BASIC_STAT_ITEMS.map((item, index) => (
          <div key={item.label} className={`supervisor-mobile-stat tone-${item.tone}`} title={stats[index]?.title}>
            <span className="supervisor-mobile-stat-icon"><Icon name={item.icon} /></span>
            <span className="supervisor-mobile-stat-label">{item.label}</span>
            <strong className="supervisor-mobile-stat-value">{stats[index]?.value ?? '0'}</strong>
          </div>
        ))}
      </section>

      <nav className="supervisor-mobile-tiles" aria-label="Staff features">
        {BASIC_HOME_TILES.filter((tile) => isPathOn(features, tile.to)).map((tile) => (
          <Link
            key={tile.label}
            to={tile.to}
            className={`supervisor-mobile-tile tone-${tile.tone} ${tile.current ? 'is-current' : ''}`}
            aria-current={tile.current ? 'page' : undefined}
          >
            <span className="supervisor-mobile-tile-icon"><Icon name={tile.icon} /></span>
            <span className="supervisor-mobile-tile-label">{tile.label}</span>
            {tile.badge === 'chat' && unreadChatCount > 0 && (
              <span className="supervisor-mobile-tile-badge" aria-label={`${unreadChatCount} unread chat messages`}>
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            )}
          </Link>
        ))}
      </nav>
    </div>
  )
}
