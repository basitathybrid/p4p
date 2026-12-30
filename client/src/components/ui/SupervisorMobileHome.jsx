import { mayOpenPage, useStaffAccess } from '../../staffAccess'
import { Link } from 'react-router-dom'
import { TilePicture } from './PageTitle'
import { TierPicture } from './TierPicture'
import { useAppLayout } from '../layout/AppLayout'
import { FeedHomeSection } from '../feed/CustomerFeed'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'

// Phone and tablet home screen for supervisors: a stat strip and a grid of feature tiles.
export const SUPERVISOR_HOME_TILES = [
  { label: 'Home', picture: 'home', to: '/supervisor', tone: 'home', current: true },
  { label: 'Analytics', picture: 'analytics', to: '/supervisor/analytics', tone: 'purple', masterOnly: true },
  { label: 'Members Approval', picture: 'approvals', to: '/supervisor/approvals', tone: 'blue' },
  { label: 'Sign Up Problems', picture: 'waiting', to: '/supervisor/signup-problems', tone: 'orange', badge: 'problems' },
  { label: 'Sign Up Scanner', picture: 'scanner', to: '/supervisor/scan', tone: 'gold' },
  { label: 'Player Details', picture: 'players', to: '/supervisor/customers', tone: 'cyan' },
  { label: 'All Transactions', picture: 'transactions', to: '/supervisor/transactions', tone: 'green' },
  { label: 'Tier Configuration', picture: 'tiers', to: '/supervisor/tiers', tone: 'gold' },
  { label: 'Home Banners', picture: 'banners', to: '/supervisor/banners', tone: 'purple', masterOnly: true },
  { label: 'Arrange Games', picture: 'games', to: '/supervisor/games', tone: 'purple', masterOnly: true },
  { label: 'Community Feed', picture: 'feed', to: '/supervisor/community', tone: 'gold' },
  { label: 'Daily Missions', picture: 'missions', to: '/supervisor/missions', tone: 'gold' },
  { label: 'Game Credit Requests', picture: 'claim', to: '/supervisor/game-credit?tab=requests', tone: 'green' },
  { label: 'Game Credit Configuration', picture: 'creditSettings', to: '/supervisor/game-credit?tab=configuration', tone: 'gold' },
  { label: 'Game Accounts', picture: 'complete', to: '/supervisor/game-accounts', tone: 'purple', badge: 'accounts' },
  { label: 'Promos', picture: 'promos', to: '/supervisor/promos', tone: 'gold' },
  { label: 'Daily Spin', picture: 'spin', to: '/supervisor/daily-spin', tone: 'purple' },
  { label: 'Cashback', picture: 'cashback', to: '/supervisor/cashback', tone: 'green' },
  { label: 'Send a Message', picture: 'message', to: '/supervisor/messages', tone: 'gold', masterOnly: true },
  { label: 'Audit Logs', picture: 'audit', to: '/supervisor/audit-logs', tone: 'orange' },
  { label: 'Support Chat', picture: 'chat', to: '/supervisor/chat', tone: 'cyan', badge: 'chat' },
  { label: 'Lounge Reports', picture: 'reports', to: '/supervisor/lounge-reports', tone: 'orange' },
  { label: 'ID Verifications', picture: 'ids', to: '/supervisor/id-verifications', tone: 'blue' },
  { label: 'Birthday Freeplay', picture: 'birthday', to: '/supervisor/birthday-freeplay', tone: 'pink' },
  { label: 'Refer a Friend', picture: 'refer', to: '/supervisor/referrals', tone: 'purple' },
  { label: 'Staff', picture: 'staff', to: '/supervisor/staff', tone: 'blue', masterOnly: true },
  { label: 'Incident Reports', picture: 'incident', to: '/supervisor/incident-reports', tone: 'orange', masterOnly: true },
  { label: 'Request a Feature', picture: 'idea', to: '/supervisor/feature-requests', tone: 'gold', masterOnly: true, notOwner: true },
  { label: 'Game Room Features', picture: 'features', to: '/supervisor/features', tone: 'purple', ownerOnly: true },
  { label: 'Feature Requests', picture: 'idea', to: '/supervisor/feature-requests', tone: 'gold', ownerOnly: true },
  { label: 'PayFe Sync', picture: 'sync', to: '/supervisor/payfe-sync', tone: 'green', ownerOnly: true },
  { label: 'Settings', picture: 'settings', to: '/supervisor/settings', tone: 'slate' },
]

export function SupervisorMobileHome({ stats }) {
  const { unreadChatCount, accountsWaiting, problemsWaiting } = useAppLayout()
  const isMaster = useIsMasterSupervisor()
  const { features, platformOwner } = useRoomFeatures('supervisor')

  return (
    <div className="supervisor-mobile-home">
      <h1 className="sr-only">Supervisor home</h1>
      <section className="supervisor-mobile-stats has-two" aria-label="Players at a glance">
        {stats.map((item) => (
          <Link key={item.title} to={item.to} className={`supervisor-mobile-stat tone-${item.tone}`}>
            <TilePicture name={item.picture} />
            <span className="supervisor-mobile-stat-label">{item.title}</span>
            <strong className="supervisor-mobile-stat-value">{item.value}</strong>
          </Link>
        ))}
      </section>

      <FeedHomeSection role="supervisor" />

      <nav className="supervisor-mobile-tiles" aria-label="Supervisor features">
        {SUPERVISOR_HOME_TILES
          .filter((tile) => (!tile.masterOnly || isMaster) && (!tile.ownerOnly || platformOwner) && !(tile.notOwner && platformOwner) && isPathOn(features, tile.to))
          .map((tile) => (
          <Link
            key={tile.label}
            to={tile.to}
            className={`supervisor-mobile-tile tone-${tile.tone} ${tile.current ? 'is-current' : ''}`}
            aria-current={tile.current ? 'page' : undefined}
          >
            <TilePicture name={tile.picture} className="supervisor-mobile-tile-picture" />
            <span className="supervisor-mobile-tile-label">{tile.label}</span>
            {tile.badge === 'chat' && unreadChatCount > 0 && (
              <span className="supervisor-mobile-tile-badge" aria-label={`${unreadChatCount} unread chat messages`}>
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            )}
            {tile.badge === 'problems' && problemsWaiting > 0 && (
              <span className="supervisor-mobile-tile-badge" aria-label={`${problemsWaiting} people to contact`}>
                {problemsWaiting > 99 ? '99+' : problemsWaiting}
              </span>
            )}
            {tile.badge === 'accounts' && accountsWaiting > 0 && (
              <span className="supervisor-mobile-tile-badge" aria-label={`${accountsWaiting} game account requests waiting`}>
                {accountsWaiting > 99 ? '99+' : accountsWaiting}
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
  { label: 'Home', picture: 'home', to: '/basic-user', tone: 'home', current: true },
  { label: 'Members Approval', picture: 'approvals', to: '/basic-user/approvals', tone: 'blue', badge: 'approvals' },
  { label: 'Player Details', picture: 'players', to: '/basic-user/customers', tone: 'cyan' },
  { label: 'Rewards & Tiers', picture: 'tiers', to: '/basic-user/tiers', tone: 'gold' },
  { label: 'Game Credit Configuration', picture: 'creditSettings', to: '/basic-user/game-credit-configuration', tone: 'gold' },
  { label: 'Daily Missions', picture: 'missions', to: '/basic-user/missions', tone: 'gold' },
  { label: 'Birthday Freeplay', picture: 'birthday', to: '/basic-user/birthday-freeplay', tone: 'pink' },
  { label: 'ID Verifications', picture: 'ids', to: '/basic-user/id-verifications', tone: 'blue' },
  { label: 'Support Chat', picture: 'chat', to: '/basic-user/chat', tone: 'cyan', badge: 'chat' },
  { label: 'Settings', picture: 'settings', to: '/basic-user/settings', tone: 'slate' },
]

const BASIC_STAT_ITEMS = [
  { label: 'Approved', tone: 'blue' },
  { label: 'Bronze', tone: 'orange' },
  { label: 'Silver', tone: 'purple' },
  { label: 'Gold', tone: 'green' },
  { label: 'Diamond', tone: 'blue' },
]

export function BasicMobileHome({ stats, waiting = 0 }) {
  const { unreadChatCount } = useAppLayout()
  const { features } = useRoomFeatures('basic')
  const access = useStaffAccess()

  return (
    <div className="supervisor-mobile-home">
      <h1 className="sr-only">Staff home</h1>
      <section className="supervisor-mobile-stats has-five" aria-label="Players at a glance">
        {BASIC_STAT_ITEMS.map((item, index) => (
          <div key={item.label} className={`supervisor-mobile-stat tone-${item.tone}`} title={stats[index]?.title}>
            {index === 0 ? <TilePicture name="approved" /> : <TierPicture tier={item.label} />}
            <span className="supervisor-mobile-stat-label">{item.label}</span>
            <strong className="supervisor-mobile-stat-value">{stats[index]?.value ?? '0'}</strong>
          </div>
        ))}
      </section>

      <nav className="supervisor-mobile-tiles" aria-label="Staff features">
        {BASIC_HOME_TILES.filter((tile) => isPathOn(features, tile.to) && mayOpenPage(access, tile.to)).map((tile) => (
          <Link
            key={tile.label}
            to={tile.to}
            className={`supervisor-mobile-tile tone-${tile.tone} ${tile.current ? 'is-current' : ''}`}
            aria-current={tile.current ? 'page' : undefined}
          >
            <TilePicture name={tile.picture} className="supervisor-mobile-tile-picture" />
            <span className="supervisor-mobile-tile-label">{tile.label}</span>
            {tile.badge === 'approvals' && waiting > 0 && (
              <span className="supervisor-mobile-tile-badge" aria-label={`${waiting} waiting for approval`}>{waiting > 99 ? '99+' : waiting}</span>
            )}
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
