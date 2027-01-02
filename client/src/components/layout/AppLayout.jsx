import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { HomeBannerCarousel } from '../ui/HomeBannerCarousel'
import { isPlayerHome, showsPageBanner } from '../../bannerPages'
import { createPortal } from 'react-dom'
import { Link, NavLink, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { GameRoomSwitcher } from '../ui/GameRoomSwitcher'
import { OwnerRoomSwitcher } from '../ui/OwnerRoomSwitcher'
import { Icon } from '../ui/Icon'
import { PICTURES, TilePicture } from '../ui/PageTitle'
import { InstallGuide, InstallMenuItem } from '../ui/InstallApp'
import { NotificationItem } from '../ui/NotificationItem'
import { HelpButton } from '../ui/HelpButton'
import { StaffSection } from '../ui/StaffSection'
import { TopbarPanel } from '../ui/TopbarPanel'
import roles from '../../data/roles'
import { isChatLocked, isOn, isPathOn, useRoomFeatures } from '../../roomFeatures'
import { MESSENGER_HOME, isMessengerPage } from '../../messengerOnly'
import { mayOpenPage, mayUse, useStaffAccess, worksHere } from '../../staffAccess'
import { inSections, useStaffSections } from '../../staffSections'
import config from '../../config'
import { TASK_DONE_EVENT } from '../../taskDone'
import { useProfilePicture } from '../../useProfilePicture'
import { initials } from '../../initials'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { AccountSettings } from '../pages/AccountSettings'
import { forgetCustomerData, recallCustomerData, rememberCustomerData } from '../../customerCache'
import { warmGamePictures } from '../../gamePictures'
import { ChatBox } from '../ui/ChatBox'
import { StrikeWarning } from '../ui/StrikeWarning'
import { SupportBox } from '../ui/SupportBox'
import { hasSupportBox } from '../../supportBox'
import { LeaderboardPopup } from '../ui/Leaderboard'
import { openSound } from '../../gorilla/sound'
import { leaveSupportChat, SUPPORT_REFRESH_INTERVAL_MS, SUPPORT_UNREAD_CHANGED } from '../../supportChat'
import { installForget, installKnown } from '../../installApp'
import { loadPush, pausePush } from '../../pushApp'
import { useAccountsWaiting, useApprovalsWaiting, useClaimsWaiting, useProblemsWaiting } from '../../waitingNumbers'
import { POINTS_CHANGED_EVENT } from '../../gameCreditEvents'
import { useBellRing, useLogoShine } from '../../liveliness'
import { warmUpPlayerPages } from '../../warmUp'
import { warmUpMasterPages } from '../../warmUpStaff'
import play4PerksLogo from '../../assets/play4perks-logo.png'
import play4PerksRoundLogo from '../../assets/play4perks-logo-round.png'
import play4PerksIcon from '../../assets/play4perks-icon.png'
import play4PerksWord from '../../assets/play4perks-word.png'
import moreThanJustPlay from '../../assets/more-than-just-play.png'
import homePicture from '../../assets/gold/home.png'
import popularGamesPicture from '../../assets/gold/games.png'
import claimCreditPicture from '../../assets/gold/claim.png'
import chatPicture from '../../assets/gold/chat.png'
import myProfilePicture from '../../assets/gold/profile.png'
import communityFeedPicture from '../../assets/gold/community.png'
import transactionsPicture from '../../assets/gold/transactions.png'
import dailyMissionsPicture from '../../assets/gold/missions.png'
import cashbackPicture from '../../assets/gold/cashback.png'
import birthdayPicture from '../../assets/gold/birthday.png'
import referFriendPicture from '../../assets/gold/refer.png'
import settingsPicture from '../../assets/gold/settings.png'
import { useScrolled } from './useScrolled'
import { askForGameRoom } from '../../roomChoice'
import { useSwipeLeft } from '../../swipeLeft'
import { signedOutByHand } from '../../passkey'
import { useHoldPageStill } from './holdPageStill'
import './PlayerHeader.css'
import './PlayerTheme.css'

// Phones and tablets held upright get the supervisor tile home instead of the sidebar.
// Matches the `@media (max-width: 1024px)` supervisor rules in App.css.
export const COMPACT_LAYOUT_QUERY = '(max-width: 1024px)'

const matchesCompactLayout = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
  window.matchMedia(COMPACT_LAYOUT_QUERY).matches

export function useIsCompactLayout() {
  const [isCompact, setIsCompact] = useState(matchesCompactLayout)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const query = window.matchMedia(COMPACT_LAYOUT_QUERY)
    const update = () => setIsCompact(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  return isCompact
}

function ShiningPicture({ src, alt = '', className = '', shining, onShone }) {
  return (
    <span className={`logo-shine${shining ? ' is-shining' : ''} ${className}`} style={{ '--picture': `url("${src}")` }} onAnimationEnd={onShone}>
      <img src={src} alt={alt} />
    </span>
  )
}

const AppLayoutContext = createContext({ unreadChatCount: 0, accountsWaiting: 0, problemsWaiting: 0, claimsWaiting: 0, approvalsWaiting: 0, setHomeBanner: () => {}, chatTap: undefined })

export function useAppLayout() {
  return useContext(AppLayoutContext)
}

// The name and contact shown in the top bar for a signed-in customer.
function customerDisplayUser(data, roleUser) {
  if (!data?.application?.name) return null
  return {
    name: data.application.name,
    role: roleUser.role,
    email: data.application.email || roleUser.email || 'ava.johnson@example.com',
    phone: data.application.phone || roleUser.phone,
  }
}

// Which dashboard's header and menus are already on the screen.
const ShellContext = createContext(null)

// The header, menus and bottom bar. App.jsx puts them around all pages of a dashboard, so they
// stay on the screen while the page inside changes; a page's own <AppLayout> then adds nothing.
export function AppLayout({ route, messengerOnly = false, children }) {
  const shell = useContext(ShellContext)
  // A supervisor's page given to a basic user stays in that person's own frame.
  if (shell === route || (shell === 'basic' && route === 'supervisor')) return children
  return <ShellContext.Provider value={route}><AppShell route={route} messengerOnly={messengerOnly}>{children}</AppShell></ShellContext.Provider>
}

// The same page without the header and menus: for a player who is still waiting for approval.
export function PlainLayout({ route, children }) {
  return <ShellContext.Provider value={route}>{children}</ShellContext.Provider>
}

function AppShell({ route, messengerOnly, children }) {
  const currentRole = roles[route]
  const access = useStaffAccess()
  // Customers: start from the account loaded earlier, so the name and avatar don't blink to
  // placeholders when the player comes back from a game.
  const cachedSession = route === 'customer' ? recallCustomerData('session') : null
  // Home shows the banner to approved players only; the home page says so once it knows.
  const [homeBanner, setHomeBanner] = useState(null)
  const location = useLocation()
  const onPlayerHome = isPlayerHome(location.pathname)
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  // The lion, or a swipe to the left, leaves the game room for the player's list of game rooms.
  const leaveRoom = () => askForGameRoom(true)
  const swipe = useSwipeLeft(route === 'customer' && !/^\/customer\/(chat|games\/.)/.test(location.pathname)
    ? () => { leaveRoom(); navigate('/customer/choose-room') } : null)
  // Features the platform owner switched off for this game room are left out of the menus;
  // Game Room Features itself is only for the platform owner.
  const { features: roomFeatures, platformOwner } = useRoomFeatures(route)
  // The same pictures as the Quick Actions tiles.
  const customerSidebar = [
    { label: 'Home', picture: homePicture, to: '/customer' },
    { label: 'My Profile & Logins', picture: myProfilePicture, to: '/customer/profile' },
    { label: 'Community Feed', picture: communityFeedPicture, to: '/customer/feed' },
    // Opens over the page (Damian, 2027-01-01: "available to look at all month we can add it to profile pic menu").
    ...(roomFeatures.leaderboard === true ? [{ label: 'Leaderboard', picture: PICTURES.trophy, to: '/customer/leaderboard', open: () => { openSound(); setBoardOpen(true) } }] : []),
    { label: 'Transactions', picture: transactionsPicture, to: '/customer/transactions' },
    { label: 'Daily Missions', picture: dailyMissionsPicture, to: '/customer/missions' },
    { label: 'Claim Game Credit', picture: claimCreditPicture, to: '/customer/game-credit' },
    { label: 'Game Account', picture: PICTURES.complete, to: '/customer/request-account' },
    // Only while a promo is on.
    ...(roomFeatures.promos === true ? [{ label: 'Promos', picture: PICTURES.promos, to: '/customer/promos' }] : []),
    { label: 'Cashback', picture: cashbackPicture, to: '/customer/cashback' },
    { label: 'Birthday Rewards', picture: birthdayPicture, to: '/customer/birthday' },
    { label: 'Refer a Friend', picture: referFriendPicture, to: '/customer/refer' },
    { label: 'Settings', picture: settingsPicture, to: '/customer/settings' },
    { label: 'Chat With Us', picture: chatPicture, to: '/customer/chat' },
    { label: 'Rules & Disclaimer', picture: PICTURES.rules, to: '/customer/rules' },
  ]
  // Phones and tablets: always-visible quick links at the bottom of customer pages.
  // Same pictures as the Quick Actions tiles on the home page.
  const customerBottomBar = [
    { label: 'Home', picture: homePicture, to: '/customer', match: (path) => path === '/customer' },
    { label: 'Games', picture: popularGamesPicture, to: '/customer/games', match: (path) => path.startsWith('/customer/games') },
    { label: 'Claim', picture: claimCreditPicture, to: '/customer/game-credit', match: (path) => path.startsWith('/customer/game-credit') },
    { label: 'Chat', picture: chatPicture, to: '/customer/chat', match: (path) => path.startsWith('/customer/chat') },
    { label: 'Feed', picture: communityFeedPicture, to: '/customer/feed', match: (path) => path.startsWith('/customer/feed') },
  ]
  const staffPictures = {
    Dashboard: PICTURES.home,
    'Player Details': PICTURES.players,
    'Rewards & Tiers': PICTURES.tiers,
    'Members Approval': PICTURES.approvals,
    'Sign Up Problems': PICTURES.waiting,
    'Sign Up Scanner': PICTURES.scanner,
    'Game Credit': PICTURES.claim,
    'Game Credit Requests': PICTURES.claim,
    'Game Accounts': PICTURES.complete,
    'Game Credit Configuration': PICTURES.creditSettings,
    'All Transactions': PICTURES.transactions,
    'Tier Configuration': PICTURES.tiers,
    'Home Banners': PICTURES.banners,
    'Arrange Games': PICTURES.games,
    'Community Feed': PICTURES.feed,
    'Daily Missions': PICTURES.missions,
    'Send a Message': PICTURES.message,
    'Incident Reports': PICTURES.incident,
    'Chat Strikes': PICTURES.strikes,
    Analytics: PICTURES.analytics,
    'Request a Feature': PICTURES.idea,
    'Feature Requests': PICTURES.idea,
    'Audit Logs': PICTURES.audit,
    'Support Chat': PICTURES.chat,
    'Lounge Reports': PICTURES.reports,
    'ID Verifications': PICTURES.ids,
    'Birthday Freeplay': PICTURES.birthday,
    Promos: PICTURES.promos,
    'Daily Spin': PICTURES.spin,
    Cashback: PICTURES.cashback,
    'Refer a Friend': PICTURES.refer,
    Staff: PICTURES.staff,
    'Game Room Features': PICTURES.features,
    'Monthly Leaderboard': PICTURES.trophy,
    'Inactive Accounts': PICTURES.players,
    'PayFe Sync': PICTURES.sync,
    Settings: PICTURES.settings,
  }
  const supervisorPaths = {
    'Members Approval': '/supervisor/approvals',
    'Sign Up Problems': '/supervisor/signup-problems',
    'Sign Up Scanner': '/supervisor/scan',
    'Player Details': '/supervisor/customers',
    'Send a Message': '/supervisor/messages',
    'Incident Reports': '/supervisor/incident-reports',
    'Chat Strikes': '/supervisor/strikes',
    Analytics: '/supervisor/analytics',
    'Request a Feature': '/supervisor/feature-requests',
    'Feature Requests': '/supervisor/feature-requests',
    'Audit Logs': '/supervisor/audit-logs',
    'All Transactions': '/supervisor/transactions',
    'Tier Configuration': '/supervisor/tiers',
    'Home Banners': '/supervisor/banners',
    'Arrange Games': '/supervisor/games',
    'Community Feed': '/supervisor/community',
    'Lounge Reports': '/supervisor/lounge-reports',
    'ID Verifications': '/supervisor/id-verifications',
    'Birthday Freeplay': '/supervisor/birthday-freeplay',
    Promos: '/supervisor/promos',
    'Daily Spin': '/supervisor/daily-spin',
    Cashback: '/supervisor/cashback',
    'Refer a Friend': '/supervisor/referrals',
    'Game Credit': '/supervisor/game-credit',
    'Game Accounts': '/supervisor/game-accounts',
    Staff: '/supervisor/staff',
    'Game Room Features': '/supervisor/features',
    'Monthly Leaderboard': '/supervisor/monthly-leaderboard',
    'Inactive Accounts': '/supervisor/inactive-accounts',
    'PayFe Sync': '/supervisor/payfe-sync',
  }
  const basicPaths = {
    'Members Approval': '/basic-user/approvals',
    'Player Details': '/basic-user/customers',
    'Rewards & Tiers': '/basic-user/tiers',
    'Game Credit Configuration': '/basic-user/game-credit-configuration',
    'Birthday Freeplay': '/basic-user/birthday-freeplay',
    'ID Verifications': '/basic-user/id-verifications',
    'Game Credit Requests': '/basic-user/game-credit',
    'Sign Up Problems': '/basic-user/signup-problems',
    'Sign Up Scanner': '/basic-user/scan',
    'All Transactions': '/basic-user/transactions',
    'Game Accounts': '/basic-user/game-accounts',
    Promos: '/basic-user/promos',
    'Daily Spin': '/basic-user/daily-spin',
    Cashback: '/basic-user/cashback',
    'Refer a Friend': '/basic-user/referrals',
    'Community Feed': '/basic-user/community',
    'Lounge Reports': '/basic-user/lounge-reports',
    'Home Banners': '/basic-user/banners',
    'Arrange Games': '/basic-user/games',
    'Send a Message': '/basic-user/messages',
    Analytics: '/basic-user/analytics',
    'Audit Logs': '/basic-user/audit-logs',
    'Incident Reports': '/basic-user/incident-reports',
    'Request a Feature': '/basic-user/feature-requests',
  }
  // Analytics, Home Banners, Arrange Games, Send a Message, Incident Reports, Chat Strikes, Request a Feature and Staff are only for the room's master supervisor account.
  const isMasterSupervisor = useIsMasterSupervisor(route === 'supervisor')
  const chatLocked = route === 'customer' && isChatLocked(roomFeatures)
  const supportChatOn = isOn(roomFeatures, 'support_chat') && !chatLocked && mayUse(access, 'chat')
  // The players' chat, in a box over the page: every Chat button opens and closes it. It is their private
  // chat with the staff (SupportBox.jsx); only where the group chat is switched on does that come first.
  const [chatBoxOpen, setChatBoxOpen] = useState(false)
  const [supportOpen, setSupportOpen] = useState(false)
  const [boardOpen, setBoardOpen] = useState(false)
  const groupChatOn = route === 'customer' && roomFeatures?.group_chat === true && !chatLocked
  const supportBoxOn = route === 'customer' && hasSupportBox(roomFeatures)
  const hasChatBox = groupChatOn || supportBoxOn
  const closeChatBox = () => { setChatBoxOpen(false); setSupportOpen(false) }
  const chatTap = hasChatBox ? (event) => { event.preventDefault(); setMobileNavOpen(false); if (chatBoxOpen) closeChatBox(); else setChatBoxOpen(true) } : undefined
  // Notifications and other links lead to the chat's own address: it opens as the same box, over the
  // page the player came from, or over Home.
  const onChatPage = location.pathname.startsWith('/customer/chat')
  const cameFromPage = useRef(false)
  useLayoutEffect(() => {
    if (!onChatPage) { cameFromPage.current = true; return }
    if (!supportBoxOn) return
    setSupportOpen(true)
    setChatBoxOpen(true)
    if (cameFromPage.current && navigationType === 'PUSH') navigate(-1)
    else navigate('/customer', { replace: true })
  }, [onChatPage, supportBoxOn])
  // Supervisors and staff (basic users) share the same phone header, tiles and Home link.
  const isStaffPortal = route === 'supervisor' || route === 'basic'
  const [menuOpen, setMenuOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [displayUser, setDisplayUser] = useState(() => customerDisplayUser(cachedSession, currentRole.user) || currentRole.user)
  // Until a player's account has loaded there is no name to show.
  const knownName = route === 'customer' && displayUser === currentRole.user ? '' : displayUser.name
  const { profileImage: toolbarProfileImage } = useProfilePicture(route)
  const [toolbarImageFailed, setToolbarImageFailed] = useState(false)
  const [showChangePassword, setShowChangePassword] = useState(false)
  const [passwordForm, setPasswordForm] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' })
  const [passwordFieldErrors, setPasswordFieldErrors] = useState({})
  const [passwordStatus, setPasswordStatus] = useState({ type: 'idle', message: '' })
  const [changingPassword, setChangingPassword] = useState(false)
  const [showPasswords, setShowPasswords] = useState({ oldPassword: false, newPassword: false, confirmPassword: false })
  const [notifications, setNotifications] = useState([])
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0)
  const { shining, onShone } = useLogoShine(route === 'customer')
  const { ringing, onRung, ringFor } = useBellRing(route === 'customer')
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notificationsLoading, setNotificationsLoading] = useState(false)
  const [expandedNotification, setExpandedNotification] = useState(null)
  const [notificationError, setNotificationError] = useState('')
  const [unreadChatCount, setUnreadChatCount] = useState(0)
  const accountsWaiting = useAccountsWaiting((route === 'supervisor' || (route === 'basic' && mayUse(access, 'game_accounts'))) && roomFeatures?.game_accounts === true, location.pathname)
  const problemsWaiting = useProblemsWaiting(route === 'supervisor' || (route === 'basic' && mayUse(access, 'signup_problems')), location.pathname)
  const claimsWaiting = useClaimsWaiting((route === 'supervisor' || (route === 'basic' && mayUse(access, 'credit_requests'))) && isOn(roomFeatures, 'game_credit'), location.pathname)
  const approvalsWaiting = useApprovalsWaiting(route === 'supervisor' || (route === 'basic' && mayUse(access, 'approve_players')), location.pathname)
  const sections = useStaffSections()
  const [unreadChatError, setUnreadChatError] = useState('')
  const scrolled = useScrolled(route === 'customer')
  useHoldPageStill()
  const menuRef = useRef(null)
  const notificationRef = useRef(null)
  const sidebarRef = useRef(null)

  // The header stays when the page changes, so whatever is open in it closes by itself.
  useEffect(() => {
    setMenuOpen(false)
    setMobileNavOpen(false)
    setNotificationsOpen(false)
    setExpandedNotification(null)
  }, [location.pathname])

  // Claim and Transactions are opened often: load them in the background shortly after the app opens.
  const warmCredit = route === 'customer' && isPathOn(roomFeatures, '/customer/game-credit')
  useEffect(() => {
    if (route !== 'customer') return undefined
    const timer = window.setTimeout(() => warmUpPlayerPages(warmCredit), 2000)
    return () => window.clearTimeout(timer)
  }, [route, warmCredit])

  // Arrange Games is a menu tap away for a master account: it opens with its games already there.
  useEffect(() => {
    if (route !== 'supervisor' || !isMasterSupervisor) return undefined
    const timer = window.setTimeout(warmUpMasterPages, 300)
    return () => window.clearTimeout(timer)
  }, [route, isMasterSupervisor])

  // The games' pictures are big: they are fetched early, so the Games page opens with them.
  useEffect(() => (route === 'customer' ? warmGamePictures() : undefined), [route])

  const getAuthToken = () => route === 'supervisor'
    ? localStorage.getItem('p4p_supervisor_token')
    : route === 'basic'
      ? localStorage.getItem('p4p_basic_token')
      : localStorage.getItem('p4p_customer_token')

  useEffect(() => {
    setToolbarImageFailed(false)
  }, [toolbarProfileImage])

  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false)
      }
    }
    const handleLeave = () => setMenuOpen(false)

    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('blur', handleLeave)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('blur', handleLeave)
    }
  }, [])

  useEffect(() => {
    function handleClickOutside(event) {
      if (notificationRef.current && !notificationRef.current.contains(event.target)) {
        setNotificationsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // The menu closes on a tap anywhere outside it (the top bar too), on Escape, and when the person
  // clicks away from the page altogether. Left out here: the menu itself, the buttons that open and
  // close it by themselves, and the clear layer over the page, which closes it on click so that the
  // tap does not also press what is under it.
  useEffect(() => {
    if (!mobileNavOpen) return undefined
    const close = () => setMobileNavOpen(false)
    const onTap = (event) => {
      if (!event.target.closest?.('.sidebar-nav, .mobile-nav-toggle, .mobile-nav-scrim, .toolbar-user')) close()
    }
    const onKey = (event) => { if (event.key === 'Escape') close() }
    document.addEventListener('pointerdown', onTap)
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', onTap)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
    }
  }, [mobileNavOpen])

  // The small arrow on top of the players' menu points at their picture.
  useLayoutEffect(() => {
    if (!mobileNavOpen || route !== 'customer') return undefined
    const place = () => {
      const from = menuRef.current?.querySelector('.toolbar-avatar')?.getBoundingClientRect()
      if (from) sidebarRef.current?.style.setProperty('--menu-arrow', `${Math.round(document.documentElement.clientWidth - from.left - from.width / 2 - 8)}px`)
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [mobileNavOpen, route])

  useEffect(() => {
    const token = localStorage.getItem(`p4p_${route}_token`)
    if (!token || !supportChatOn) {
      setUnreadChatCount(0)
      setUnreadChatError('')
      return undefined
    }

    const controller = new AbortController()
    let requestId = 0
    async function loadUnread() {
      const currentRequest = ++requestId
      try {
        const response = await fetch(`${config.REST_API.Support.Base}/unread${route === 'supervisor' ? '?room=all' : ''}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: controller.signal,
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to load unread chat count.')
        if (!controller.signal.aborted && currentRequest === requestId) {
          setUnreadChatCount(data.unreadCount)
          setUnreadChatError('')
        }
      } catch (error) {
        if (!controller.signal.aborted && currentRequest === requestId) setUnreadChatError(error.message)
      }
    }
    loadUnread()
    const interval = window.setInterval(loadUnread, SUPPORT_REFRESH_INTERVAL_MS)
    window.addEventListener(SUPPORT_UNREAD_CHANGED, loadUnread)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      window.removeEventListener(SUPPORT_UNREAD_CHANGED, loadUnread)
    }
  }, [route, location.pathname, supportChatOn])

  useEffect(() => {
    const token = getAuthToken()
    if (!token) return undefined

    const controller = new AbortController()
    const loadNotifications = () => fetch(config.REST_API.Notifications.List, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null)
        // The room's master switched this staff account off, or the game room was frozen: sign out
        // at once.
        if (response.status === 401 && ['ACCOUNT_OFF', 'ROOM_FROZEN', 'NUMBER_CHANGED', 'PHONE_BANNED'].includes(data?.code)) {
          window.sessionStorage.setItem('p4p_login_notice', data.message)
          handleLogout()
          return
        }
        if (!response.ok) throw new Error(data?.message || 'Unable to load notifications.')
        const latest = Array.isArray(data.notifications) ? data.notifications : []
        setNotifications(latest)
        setUnreadNotificationCount(Number(data.unreadCount) || 0)
        ringFor(latest)
        setNotificationError('')
      })
      .catch((error) => {
        if (!controller.signal.aborted) setNotificationError(error.message || 'Unable to load notifications.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setNotificationsLoading(false)
      })

    setNotificationsLoading(true)
    loadNotifications()
    const interval = window.setInterval(loadNotifications, 30000)
    window.addEventListener(TASK_DONE_EVENT, loadNotifications)
    return () => {
      controller.abort()
      window.removeEventListener(TASK_DONE_EVENT, loadNotifications)
      window.clearInterval(interval)
    }
  }, [route, notificationsOpen, location.pathname, location.search])

  useEffect(() => {
    const nextDisplayUser = { ...currentRole.user }
    const remembered = route === 'customer' ? recallCustomerData('session') : null

    if (route === 'supervisor') {
      const name = localStorage.getItem('p4p_supervisor_name')
      const email = localStorage.getItem('p4p_supervisor_email')
      if (name) {
        nextDisplayUser.name = name
      }
      if (email) {
        nextDisplayUser.email = email
      } else {
        delete nextDisplayUser.email
      }
      setDisplayUser(nextDisplayUser)

      const token = localStorage.getItem('p4p_supervisor_token')
      if (token) {
        loadPush('supervisor')
        fetch(config.REST_API.Supervisor.Profile, {
          headers: { Authorization: 'Bearer ' + token },
        })
          .then((response) => {
            if (!response.ok) throw new Error('Unable to load supervisor email.')
            return response.json()
          })
          .then((data) => {
            if (!data?.profile) return
            const profile = data.profile
            if (profile.email) localStorage.setItem('p4p_supervisor_email', profile.email)
            setDisplayUser((current) => ({
              ...current,
              name: profile.name || current.name,
              email: profile.email || current.email,
            }))
          })
          .catch((error) => console.error('Unable to load supervisor email:', error))
      }
      return
    }

    if (route === 'basic') {
      if (mayUse(access, 'chat')) loadPush('basic')
      const name = localStorage.getItem('p4p_basic_username')
      const email = localStorage.getItem('p4p_basic_email')
      if (name) {
        nextDisplayUser.name = name
      }
      if (email) {
        nextDisplayUser.email = email
      } else {
        delete nextDisplayUser.email
      }
      setDisplayUser(nextDisplayUser)

      const token = localStorage.getItem('p4p_basic_token')
      if (token) {
        fetch(config.REST_API.Basic.Profile, { headers: { Authorization: 'Bearer ' + token } })
          .then((response) => (response.ok ? response.json() : null))
          .then((data) => {
            const profile = data?.profile
            if (!profile) return
            if (profile.name) localStorage.setItem('p4p_basic_username', profile.name)
            if (profile.email) localStorage.setItem('p4p_basic_email', profile.email)
            setDisplayUser((current) => ({
              ...current,
              name: profile.name || current.name,
              email: profile.email || current.email,
            }))
          })
          .catch(() => {})
      }
      return
    }

    const token = localStorage.getItem('p4p_customer_token')
    if (!token) {
      setDisplayUser(nextDisplayUser)
      return
    }

    fetch(config.REST_API.Customer.Session, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) {
          // Keep what is on screen if this refresh failed but an earlier load worked.
          if (!remembered) setDisplayUser(nextDisplayUser)
          return
        }
        rememberCustomerData('session', data)
        installKnown(data.homeScreen, data.homeScreenOpened)
        if (data.status === 'approved') loadPush()
        setDisplayUser(customerDisplayUser(data, currentRole.user) || nextDisplayUser)
      })
      .catch(() => { if (!remembered) setDisplayUser(nextDisplayUser) })
    // Players: again on every page, so points and status stay current.
  }, [route, currentRole.user, route === 'customer' ? location.pathname : '', mayUse(access, 'chat')])

  // Game credit requests hold and use points, so keep the remembered session's points current.
  useEffect(() => {
    if (route !== 'customer') return undefined
    const refreshPoints = () => {
      const token = localStorage.getItem('p4p_customer_token')
      if (!token) return
      fetch(config.REST_API.Customer.Session, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!data) return
          rememberCustomerData('session', data)
        })
        .catch(() => {})
    }
    window.addEventListener(POINTS_CHANGED_EVENT, refreshPoints)
    return () => window.removeEventListener(POINTS_CHANGED_EVENT, refreshPoints)
  }, [route])

  // Signs out of this dashboard only; other dashboards open in other tabs stay signed in.
  const handleLogout = () => {
    pausePush()
    if (route === 'customer') signedOutByHand()
    const keys = {
      supervisor: ['p4p_supervisor_token', 'p4p_supervisor_name', 'p4p_supervisor_email'],
      basic: ['p4p_basic_token', 'p4p_basic_username', 'p4p_basic_email'],
      customer: ['p4p_customer_token', 'p4p_customer_phone', 'p4p_choose_room'],
    }[route === 'supervisor' || route === 'basic' ? route : 'customer']
    keys.forEach((key) => localStorage.removeItem(key))
    localStorage.removeItem('p4p_user_role')
    // No full load, which would show an empty screen: what this player's visit left in memory is dropped by hand.
    if (route === 'customer') { forgetCustomerData(); installForget() }
    navigate(route === 'supervisor' ? '/supervisorlogin' : route === 'basic' ? '/basicuserlogin' : '/login')
  }

  // Phones and tablets have no side menu, so a player's picture opens the whole menu there.
  const handleUserClick = () => {
    if (route === 'customer' && window.matchMedia('(max-width: 1024px)').matches) setMobileNavOpen((open) => !open)
    else setMenuOpen((open) => !open)
  }

  const handleNotificationToggle = () => {
    setNotificationsOpen((open) => !open)
    setExpandedNotification(null)
  }

  const handleNotificationRead = async (notification) => {
    if (!notification.readAt) {
      const token = getAuthToken()

      try {
        const response = await fetch(config.REST_API.Notifications.MarkRead(notification.id), {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!response.ok) throw new Error('Unable to mark notification read.')
        setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item))
        setUnreadNotificationCount((count) => Math.max(0, count - 1))
        setNotificationError('')
      } catch (error) {
        setNotificationError(error.message)
      }
    }
  }

  const handleNotificationOpen = async (notification) => {
    await handleNotificationRead(notification)
    setNotificationsOpen(false)
    navigate(notification.metadata?.approvalStatus === 'superseded' ? '/supervisor#pending-applications' : notification.actionUrl)
  }

  const handleMarkAllNotificationsRead = async () => {
    const token = getAuthToken()
    try {
      const response = await fetch(config.REST_API.Notifications.MarkAllRead, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) throw new Error('Unable to mark notifications read.')
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })))
      setUnreadNotificationCount(0)
      setNotificationError('')
    } catch (error) {
      setNotificationError(error.message)
    }
  }

  const closeChangePassword = () => {
    setShowChangePassword(false)
  }

  const handlePasswordFieldChange = (event) => {
    const { name, value } = event.target
    setPasswordForm((current) => ({ ...current, [name]: value }))
    setPasswordFieldErrors((current) => {
      if (!current[name]) return current
      const next = { ...current }
      delete next[name]
      return next
    })
  }

  const handleChangePasswordSubmit = async (event) => {
    event.preventDefault()
    setPasswordStatus({ type: 'idle', message: '' })

    const errors = {}
    if (!passwordForm.oldPassword.trim()) errors.oldPassword = 'This field is required.'
    if (!passwordForm.newPassword.trim()) {
      errors.newPassword = 'This field is required.'
    } else if (passwordForm.newPassword.length < 8) {
      errors.newPassword = 'Password must be at least 8 characters.'
    }
    if (!passwordForm.confirmPassword.trim()) {
      errors.confirmPassword = 'This field is required.'
    } else if (!errors.newPassword && passwordForm.confirmPassword !== passwordForm.newPassword) {
      errors.confirmPassword = 'Passwords do not match.'
    }

    if (Object.keys(errors).length > 0) {
      setPasswordFieldErrors(errors)
      return
    }

    setPasswordFieldErrors({})
    setChangingPassword(true)

    const token = route === 'supervisor'
      ? localStorage.getItem('p4p_supervisor_token')
      : route === 'basic'
        ? localStorage.getItem('p4p_basic_token')
        : localStorage.getItem('p4p_customer_token')

    try {
      const response = await fetch(config.REST_API.Auth.ChangePassword, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ oldPassword: passwordForm.oldPassword, newPassword: passwordForm.newPassword }),
      })
      const data = await response.json()

      if (!response.ok) {
        setPasswordStatus({ type: 'error', message: data.message || 'Unable to change password.' })
        return
      }

      setPasswordStatus({ type: 'success', message: data.message || 'Password updated successfully.' })
      setPasswordForm({ oldPassword: '', newPassword: '', confirmPassword: '' })
    } catch (error) {
      setPasswordStatus({ type: 'error', message: 'Something went wrong while changing your password.' })
    } finally {
      setChangingPassword(false)
    }
  }

  const menuItems = (route === 'customer'
    ? customerSidebar
    : currentRole.sidebar
      .filter((item) => !['Analytics', 'Home Banners', 'Arrange Games', 'Send a Message', 'Incident Reports', 'Chat Strikes', 'Request a Feature', 'Staff'].includes(item) || route === 'basic' || (route === 'supervisor' && isMasterSupervisor))
      .filter((item) => !['Game Room Features', 'Feature Requests', 'PayFe Sync', 'Monthly Leaderboard', 'Inactive Accounts'].includes(item) || (route === 'supervisor' && platformOwner))
      // The platform owner reads the requests instead of sending them.
      .filter((item) => item !== 'Request a Feature' || !platformOwner)
      .map((item, index) => ({
      label: index === 0 ? 'Home' : item,
      picture: index === 0 ? PICTURES.home : staffPictures[item],
      icon: 'info',
    to: route === 'supervisor' && supervisorPaths[item]
      ? supervisorPaths[item]
      : route === 'basic' && basicPaths[item]
      ? basicPaths[item]
      : item === 'Support Chat'
      ? `${currentRole.path}/chat`
      : item === 'Settings'
      ? `${currentRole.path}/settings`
      : item === 'Daily Missions'
        ? `${currentRole.path}/missions`
        : currentRole.path,
    }))
  ).filter((item) => isPathOn(roomFeatures, item.to) && mayOpenPage(access, item.to) && (!messengerOnly || isMessengerPage(item.to)))
  const menuItem = (item, index) => {
    const isSettingsPage = location.pathname.endsWith('/settings')
    // Several items still share a page (e.g. not-yet-built ones point at Home), so only the
    // first item for an address counts as the current page; the others highlight on hover only.
    const ownsPath = menuItems.findIndex((other) => other.to === item.to) === index
    const isActive = isSettingsPage
      ? item.label === 'Settings'
      : location.pathname === item.to && ownsPath
    if (route === 'supervisor' && item.label === 'Game Credit') {
      return (
        <GameCreditNavItem
          key={item.label}
          item={item}
          isActive={isActive}
          pending={claimsWaiting}
          onNavigate={() => setMobileNavOpen(false)}
        />
      )
    }
    if (chatLocked && item.to === '/customer/chat') {
      return (
        <span key={item.label} className="nav-item is-chat-locked">
          <span className="nav-icon has-picture"><img src={item.picture} alt="" /></span>
          <span className="nav-label">{item.label}</span>
          <span className="chat-soon">🔒 Coming soon</span>
        </span>
      )
    }
    if (item.open) {
      return (
        <button key={item.label} type="button" className="nav-item nav-item-button" aria-haspopup="dialog" onClick={() => { setMobileNavOpen(false); item.open() }}>
          <span className="nav-icon has-picture"><img src={item.picture} alt="" /></span>
          <span className="nav-label">{item.label}</span>
        </button>
      )
    }
    return (
      <NavLink
        key={item.label}
        to={item.to}
        end={item.label !== 'Settings'}
        // A function, so NavLink doesn't add its own "active" class by matching the address.
        aria-current={isActive ? 'page' : 'false'}
        className={() => `nav-item ${item.label.length > 22 ? 'nav-item-long-label' : ''} ${isActive ? 'active' : ''}`}
        onClick={item.to === '/customer/chat' && chatTap ? chatTap : () => setMobileNavOpen(false)}
      >
        <span className={`nav-icon${item.picture ? ' has-picture' : ''}`}>
          {item.picture ? <img src={item.picture} alt="" /> : <Icon name={item.icon} />}
        </span>
        <span className="nav-label">{item.label}</span>
        {(item.label === 'Support Chat' || item.label === 'Chat With Us') && unreadChatCount > 0 && (
          <span className="chat-unread-badge" aria-label={`${unreadChatCount} unread chat messages`}>{unreadChatCount > 99 ? '99+' : unreadChatCount}</span>
        )}
        {item.label === 'Game Credit Requests' && claimsWaiting > 0 && (
          <span className="chat-unread-badge" aria-label={`${claimsWaiting} claims waiting`}>{claimsWaiting > 99 ? '99+' : claimsWaiting}</span>
        )}
        {item.label === 'Members Approval' && approvalsWaiting > 0 && (
          <span className="chat-unread-badge" aria-label={`${approvalsWaiting} players waiting for approval`}>{approvalsWaiting > 99 ? '99+' : approvalsWaiting}</span>
        )}
        {item.label === 'Sign Up Problems' && problemsWaiting > 0 && (
          <span className="chat-unread-badge" aria-label={`${problemsWaiting} people to contact`}>{problemsWaiting > 99 ? '99+' : problemsWaiting}</span>
        )}
        {item.label === 'Game Accounts' && accountsWaiting > 0 && (
          <span className="chat-unread-badge" aria-label={`${accountsWaiting} game account requests waiting`}>{accountsWaiting > 99 ? '99+' : accountsWaiting}</span>
        )}
      </NavLink>
    )
  }
  const menuWaiting = { 'Members Approval': approvalsWaiting, 'Game Credit': claimsWaiting, 'Game Accounts': accountsWaiting, 'Sign Up Problems': problemsWaiting, 'Support Chat': unreadChatCount }

  return (
    <div className={`app-shell ${route === 'customer' ? `customer-shell${scrolled ? ' is-scrolled' : ''}` : route === 'supervisor' ? 'supervisor-shell' : route === 'basic' ? (worksHere(access, location.pathname) ? 'supervisor-shell is-given' : 'basic-shell') : ''}`}>
      <aside className="sidebar" ref={sidebarRef}>
        {mobileNavOpen && <div className="mobile-nav-scrim" aria-hidden="true" onClick={() => setMobileNavOpen(false)} onPointerCancel={() => setMobileNavOpen(false)} />}
        <div className="brand-block">
          <div className="brand-stack">
            <div className="brand-mark">
              {route === 'customer' ? (
                <Link to="/customer/choose-room" className="brand-home" aria-label="Play4Perks, go to your game rooms" onClick={leaveRoom}>
                  <span className="brand-emblem">
                    <ShiningPicture src={play4PerksIcon} shining={shining} onShone={onShone} />
                    <ShiningPicture src={play4PerksWord} shining={shining} />
                  </span>
                  <ShiningPicture className="brand-emblem-small" src={play4PerksIcon} shining={shining} onShone={onShone} />
                </Link>
              ) : (
                <>
                  <img className="brand-logo" src={play4PerksLogo} alt="Play4Perks" />
                  <img className="brand-badge" src={play4PerksRoundLogo} alt="Play4Perks" />
                </>
              )}
            </div>
            <div className="brand-tagline">Play More Earn More</div>
          </div>
          {/* Players open the menu with their picture in the top bar. */}
          {route !== 'customer' && (
            <button
              type="button"
              className="mobile-nav-toggle"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <Icon name={mobileNavOpen ? 'x' : 'menu'} />
              {supportChatOn && unreadChatCount > 0 && <span className="mobile-chat-unread-badge" aria-label={`${unreadChatCount} unread chat messages`}>{unreadChatCount > 99 ? '99+' : unreadChatCount}</span>}
            </button>
          )}
        </div>

        <nav className={`sidebar-nav ${mobileNavOpen ? 'mobile-nav-open' : ''}`}>
          {route === 'supervisor' && !messengerOnly ? inSections(menuItems).map((section) => {
            const open = sections.isOpen(section, section.items.some((item) => location.pathname === item.to))
            return (
              <StaffSection
                key={section.id}
                title={section.title}
                count={section.items.length}
                waiting={section.items.reduce((sum, item) => sum + (menuWaiting[item.label] || 0), 0)}
                open={open}
                onToggle={() => sections.setOpen(section, !open)}
                className="staff-section-items"
              >
                {section.items.map((item) => menuItem(item, menuItems.indexOf(item)))}
              </StaffSection>
            )
          }) : menuItems.map(menuItem)}
          {route === 'customer' && <InstallMenuItem onChoose={() => setMobileNavOpen(false)} />}
          {unreadChatError && <p className="chat-unread-error" role="status">{unreadChatError}</p>}
          {route === 'customer' && (
            <button type="button" className="nav-item nav-logout" onClick={handleLogout}>
              <span className="nav-icon"><Icon name="logout" /></span>
              <span className="nav-label">Log Out</span>
            </button>
          )}
        </nav>
        {mobileNavOpen && route === 'customer' && <span className="topbar-panel-arrow for-menu" aria-hidden="true" />}

        {route === 'supervisor' ? (
          <div className="p4p-sidebar-promo p4p-sidebar-promo-image-only">
            <img
              src={moreThanJustPlay}
              alt="More Than Just Play"
              className="p4p-sidebar-promo-image"
            />
          </div>
        ) : (
          <div className="p4p-sidebar-promo">
            <div className="p4p-sidebar-promo-stack">
              <img
                src={moreThanJustPlay}
                alt="More Than Just Play"
                className="p4p-sidebar-promo-image"
              />

              {route !== 'basic' && (
                <button
                  type="button"
                  className={`p4p-promo-button ${route === 'customer' ? 'is-lounge' : ''}`}
                  onClick={route === 'customer' ? () => { setMobileNavOpen(false); navigate('/customer/games') } : undefined}
                >
                  <span>{route === 'customer' ? 'Lounge play' : 'Play Now'}</span>
                  <span className="p4p-promo-arrow">→</span>
                </button>
              )}
            </div>
          </div>
        )}

        <button type="button" className="sidebar-logout" onClick={handleLogout}>
          <span className="logout-icon"><Icon name="logout" /></span>
          <span>Log Out</span>
        </button>
      </aside>

      <InstallGuide staff={isStaffPortal} />

      <main className="main-panel">
        <header className="topbar">
          <button type="button" className="header-menu" aria-label="Open menu">
            <Icon name="menu" />
          </button>

          {isStaffPortal && (
            <Link to={currentRole.path} className="supervisor-mobile-brand" aria-label={route === 'supervisor' ? 'Supervisor home' : 'Home'}>
              <img className="brand-badge" src={play4PerksRoundLogo} alt="Play4Perks" />
            </Link>
          )}

          <div className="topbar-actions">
            {route === 'supervisor' && platformOwner && <OwnerRoomSwitcher />}
            {isStaffPortal && !platformOwner && (
              <div className="supervisor-mobile-identity" aria-label={`Signed in as ${displayUser.name}`}>
                {toolbarProfileImage && !toolbarImageFailed
                  ? <img className="supervisor-mobile-identity-photo" src={toolbarProfileImage} alt="" onError={() => setToolbarImageFailed(true)} />
                  : <TilePicture name="staff" className="supervisor-mobile-identity-picture" />}
                <span className="supervisor-mobile-identity-copy">
                  <span className="supervisor-mobile-identity-tags">
                    <span className="supervisor-mobile-identity-tag">{route !== 'supervisor' ? 'PayFe Operations' : 'CK Manager'}</span>
                    {isMasterSupervisor && <span className="master-badge">Master</span>}
                  </span>
                  <span className="supervisor-mobile-identity-name">{displayUser.name}</span>
                </span>
              </div>
            )}
            {route === 'customer' && <GameRoomSwitcher />}
            {route === 'customer' && <HelpButton />}
            <span className="notification-wrap" ref={notificationRef}>
              <span className={`notification-bell${ringing ? ' is-ringing' : ''}`} onAnimationEnd={(event) => { if (event.animationName === 'bell-swing') onRung() }}>
                <button type="button" className="header-icon" aria-label={unreadNotificationCount > 0 ? `Notifications, ${unreadNotificationCount} unread` : 'Notifications'} aria-expanded={notificationsOpen} onClick={handleNotificationToggle}><Icon name="bell" /></button>
                {unreadNotificationCount > 0 && <span className="notification-badge" aria-hidden="true">{unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}</span>}
              </span>
              {notificationsOpen && (
                <TopbarPanel className="notifications-dropdown" role="dialog" aria-label="Notifications">
                  <div className="topbar-panel-head notifications-header">
                    <strong>Notifications</strong>
                    <button type="button" onClick={handleMarkAllNotificationsRead} disabled={unreadNotificationCount === 0}>Mark all read</button>
                  </div>
                  <div className="topbar-panel-list notifications-list">
                    {notificationError && <div className="notifications-empty" role="alert">{notificationError}</div>}
                    {notificationsLoading && <div className="notifications-empty">Loading notifications...</div>}
                    {!notificationsLoading && notifications.length === 0 && <div className="notifications-empty">You’re all caught up.</div>}
                    {!notificationsLoading && notifications.map((notification) => (
                      <NotificationItem
                        key={notification.id}
                        notification={notification}
                        staff={isStaffPortal}
                        expanded={expandedNotification === notification.id}
                        onToggle={() => setExpandedNotification((id) => id === notification.id ? null : notification.id)}
                        onRead={handleNotificationRead}
                        onOpen={handleNotificationOpen}
                      />
                    ))}
                  </div>
                </TopbarPanel>
              )}
            </span>
            <div className="toolbar-user-menu" ref={menuRef}>
              <button className="toolbar-user" aria-haspopup="true" aria-label={route === 'customer' ? `Menu${knownName && `, ${knownName}`}` : undefined} aria-expanded={menuOpen || (route === 'customer' && mobileNavOpen)} onClick={handleUserClick}>
                <div className="toolbar-avatar">
                  {toolbarProfileImage && !toolbarImageFailed
                    ? <img src={toolbarProfileImage} alt="" onError={() => setToolbarImageFailed(true)} />
                    : initials(knownName, '')}
                </div>
                <div className="toolbar-user-text">
                  <div className="toolbar-name">
                    {knownName}
                    {route === 'supervisor' && isMasterSupervisor && <span className="master-badge" title={platformOwner ? 'Controls every game room' : 'Master account of this game room'}>{platformOwner ? 'Grandmaster' : 'Master'}</span>}
                  </div>
                  <div className="toolbar-role">{route === 'supervisor' ? displayUser.email : knownName && (displayUser.email || displayUser.role)}</div>
                </div>
                <span className="toolbar-chevron"><Icon name="chevron" /></span>
              </button>
              {menuOpen && (
                <TopbarPanel className="toolbar-dropdown">
                  <div className="topbar-panel-head"><span>{displayUser.name}</span></div>
                  {/* No Home tiles for messenger-only staff, so on a phone this is the way to their password. */}
                  {messengerOnly && (location.pathname.endsWith('/settings')
                    ? <button className="toolbar-dropdown-item" onClick={() => navigate(MESSENGER_HOME)}><Icon name="message" /> Support Chat</button>
                    : <button className="toolbar-dropdown-item" onClick={() => navigate('/basic-user/settings')}><Icon name="settings" /> Settings</button>)}
                  <button className="toolbar-dropdown-item" onClick={handleLogout}><Icon name="logout" /> Log out</button>
                </TopbarPanel>
              )}
            </div>
          </div>
        </header>

        <div className="content-area" {...swipe}>
          {/* One place for all pages, so the banner stays still when the page under it changes. */}
          {route === 'customer' && (onPlayerHome ? homeBanner ?? (cachedSession ? cachedSession.status === 'approved' : Boolean(recallCustomerData('banners')?.banners?.length)) : showsPageBanner(location.pathname)) && <HomeBannerCarousel onPage={!onPlayerHome} />}
          {/* Grandmasters get no strikes. */}
          {route === 'supervisor' && platformOwner === false && <StrikeWarning />}
          {isStaffPortal && !messengerOnly && (location.pathname !== currentRole.path || location.hash) && (
            <Link to={currentRole.path} state={{ keepPlace: true }} className="supervisor-mobile-back">
              <Icon name="chevron" className="supervisor-mobile-back-icon" />
              <span>Home</span>
            </Link>
          )}
          <AppLayoutContext.Provider value={{ unreadChatCount, accountsWaiting, problemsWaiting, claimsWaiting, approvalsWaiting, setHomeBanner, chatTap }}>
          {location.pathname.endsWith('/settings') && ['customer', 'supervisor', 'basic'].includes(route)
            ? (
              <AccountSettings
                role={route}
                displayUser={displayUser}
                onProfileChange={(profile) => setDisplayUser((current) => ({
                  ...current,
                  name: profile.name || current.name,
                  email: profile.email || current.email,
                }))}
              />
            )
            : children}
          </AppLayoutContext.Provider>
        </div>

        {route === 'customer' && (
          <nav className="customer-bottom-bar" aria-label="Quick links">
            {customerBottomBar.filter((item) => isPathOn(roomFeatures, item.to)).map((item) => {
              if (chatLocked && item.label === 'Chat') {
                return (
                  <span key={item.label} className="customer-bottom-tab is-chat-locked" role="img" aria-label="Chat, coming soon">
                    <span className="customer-bottom-icon">
                      <span className="stat-picture"><img src={item.picture} alt="" /></span>
                      <span className="customer-bottom-lock">🔒</span>
                    </span>
                    <span>Coming soon</span>
                  </span>
                )
              }
              const active = item.match(location.pathname)
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className={`customer-bottom-tab${active ? ' is-active' : ''}${item.label === 'Chat' && hasChatBox && chatBoxOpen ? ' has-box' : ''}`}
                  data-chat-tab={item.label === 'Chat' || undefined}
                  aria-current={active ? 'page' : undefined}
                  // Like other chat apps: tapping Chat while the chat is open minimizes it.
                  onClick={item.label === 'Chat' && active ? (event) => { event.preventDefault(); leaveSupportChat(navigate) } : item.label === 'Chat' ? chatTap : undefined}
                >
                  <span className="customer-bottom-icon">
                    <span className="stat-picture"><img src={item.picture} alt="" /></span>
                    {item.label === 'Chat' && unreadChatCount > 0 && (
                      <span className="customer-bottom-badge" aria-label={`${unreadChatCount} unread chat messages`}>{unreadChatCount > 99 ? '99+' : unreadChatCount}</span>
                    )}
                  </span>
                  <span>{item.label}</span>
                </Link>
              )
            })}
          </nav>
        )}
        {/* Computers: the round chat button on Home opens the same box. */}
        {hasChatBox && !chatBoxOpen && onPlayerHome && (
          <button type="button" className="chat-box-launcher" aria-label={`Open P4P Chat${unreadChatCount ? `, ${unreadChatCount} new messages from P4P Support` : ''}`} onClick={chatTap}>
            <Icon name="message" />
            {unreadChatCount > 0 && <em aria-hidden="true">{unreadChatCount > 99 ? '99+' : unreadChatCount}</em>}
          </button>
        )}
        {boardOpen && <LeaderboardPopup onClose={() => setBoardOpen(false)} />}
        {hasChatBox && chatBoxOpen && (groupChatOn && !supportOpen
          ? <ChatBox hidden={mobileNavOpen || menuOpen || notificationsOpen} supportUnread={unreadChatCount} onSupport={supportBoxOn ? () => setSupportOpen(true) : undefined} onClose={closeChatBox} />
          : <SupportBox hidden={mobileNavOpen || menuOpen || notificationsOpen} unread={unreadChatCount} onClose={closeChatBox} />
        )}
      </main>

      {showChangePassword && (
        <div className="modal-overlay" onClick={closeChangePassword}>
          <div className="modal-card password-modal" role="dialog" aria-modal="true" aria-labelledby="password-modal-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3 id="password-modal-title">Change Password</h3>
              <button type="button" className="modal-close" aria-label="Close" onClick={closeChangePassword}>
                <Icon name="x" />
              </button>
            </div>

            {passwordStatus.message && (
              <div className={`status-banner ${passwordStatus.type}`}>{passwordStatus.message}</div>
            )}

            <form onSubmit={handleChangePasswordSubmit} className="signup-form" noValidate>
              <label>
                Current Password
                <span className="password-input-wrap">
                  <input
                    type={showPasswords.oldPassword ? 'text' : 'password'}
                    name="oldPassword"
                    autoComplete="current-password"
                    value={passwordForm.oldPassword}
                    onChange={handlePasswordFieldChange}
                    placeholder="Enter current password"
                    className={passwordFieldErrors.oldPassword ? 'input-error' : ''}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={showPasswords.oldPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPasswords((current) => ({ ...current, oldPassword: !current.oldPassword }))}
                  >
                    <Icon name={showPasswords.oldPassword ? 'eye' : 'eyeOff'} />
                  </button>
                </span>
                {passwordFieldErrors.oldPassword && <span className="field-error-msg">{passwordFieldErrors.oldPassword}</span>}
              </label>
              <label>
                New Password
                <span className="password-input-wrap">
                  <input
                    type={showPasswords.newPassword ? 'text' : 'password'}
                    name="newPassword"
                    autoComplete="new-password"
                    value={passwordForm.newPassword}
                    onChange={handlePasswordFieldChange}
                    placeholder="At least 8 characters"
                    className={passwordFieldErrors.newPassword ? 'input-error' : ''}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={showPasswords.newPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPasswords((current) => ({ ...current, newPassword: !current.newPassword }))}
                  >
                    <Icon name={showPasswords.newPassword ? 'eye' : 'eyeOff'} />
                  </button>
                </span>
                {passwordFieldErrors.newPassword && <span className="field-error-msg">{passwordFieldErrors.newPassword}</span>}
              </label>
              <label>
                Confirm New Password
                <span className="password-input-wrap">
                  <input
                    type={showPasswords.confirmPassword ? 'text' : 'password'}
                    name="confirmPassword"
                    autoComplete="new-password"
                    value={passwordForm.confirmPassword}
                    onChange={handlePasswordFieldChange}
                    placeholder="Re-enter new password"
                    className={passwordFieldErrors.confirmPassword ? 'input-error' : ''}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={showPasswords.confirmPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPasswords((current) => ({ ...current, confirmPassword: !current.confirmPassword }))}
                  >
                    <Icon name={showPasswords.confirmPassword ? 'eye' : 'eyeOff'} />
                  </button>
                </span>
                {passwordFieldErrors.confirmPassword && <span className="field-error-msg">{passwordFieldErrors.confirmPassword}</span>}
              </label>

              <div className="signup-actions">
                <button type="submit" className="primary-btn" disabled={changingPassword}>
                  {changingPassword ? 'Updating...' : 'Update Password'}
                </button>
                <button type="button" className="secondary-btn" onClick={closeChangePassword} disabled={changingPassword}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default AppLayout

// Supervisor "Game Credit" menu item. With a mouse, hovering opens a small menu beside it with Requests and
// Configuration; clicking the item itself opens Requests. On phones and touch screens there is no hover,
// so tapping the item shows the two choices underneath it instead.
const GAME_CREDIT_LINKS = [
  { tab: 'requests', label: 'Game Credit Requests', hint: 'Review and complete player requests', picture: 'claim' },
  { tab: 'configuration', label: 'Game Credit Configuration', hint: '$1 rate and credit amounts', picture: 'creditSettings' },
]

function GameCreditNavItem({ item, isActive, pending, onNavigate }) {
  const location = useLocation()
  const navigate = useNavigate()
  const anchorRef = useRef(null)
  const closeTimer = useRef(null)
  const [flyout, setFlyout] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const currentTab = location.pathname === item.to && new URLSearchParams(location.search).get('tab') === 'configuration' ? 'configuration' : 'requests'

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  const usesTap = () => window.matchMedia('(max-width: 760px), (hover: none)').matches

  const open = () => {
    if (usesTap()) return
    window.clearTimeout(closeTimer.current)
    const rect = anchorRef.current?.getBoundingClientRect()
    if (rect) setFlyout({ top: rect.top, left: rect.right + 12 })
  }
  // A short delay lets the mouse cross the gap between the item and the menu.
  const closeSoon = () => {
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setFlyout(null), 180)
  }

  const go = (tab) => {
    setFlyout(null)
    setExpanded(false)
    onNavigate()
    navigate(`${item.to}?tab=${tab}`)
  }

  const badge = pending > 0 && (
    <span className="nav-count-badge" aria-label={`${pending} game credit requests waiting`}>{pending > 99 ? '99+' : pending}</span>
  )

  return (
    <div className="nav-group" onMouseEnter={open} onMouseLeave={closeSoon}>
      <NavLink
        ref={anchorRef}
        to={`${item.to}?tab=requests`}
        end
        aria-current={isActive ? 'page' : 'false'}
        aria-haspopup="menu"
        aria-expanded={Boolean(flyout) || expanded}
        className={() => `nav-item nav-item-has-sub ${isActive ? 'active' : ''}`}
        onClick={(event) => {
          if (usesTap()) {
            event.preventDefault()
            setExpanded((value) => !value)
            return
          }
          setFlyout(null)
          onNavigate()
        }}
        onFocus={open}
        onBlur={(event) => { if (!event.relatedTarget?.closest?.('.nav-flyout')) closeSoon() }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') { open(); window.setTimeout(() => document.querySelector('.nav-flyout a')?.focus(), 0) }
          if (event.key === 'Escape') setFlyout(null)
        }}
      >
        <span className="nav-icon has-picture"><img src={item.picture} alt="" /></span>
        <span className="nav-label">{item.label}</span>
        {badge}
        <span className={`nav-sub-arrow ${expanded ? 'is-open' : ''}`} aria-hidden="true">▸</span>
      </NavLink>

      {expanded && (
        <div className="nav-sub-list" role="menu">
          {GAME_CREDIT_LINKS.map((link) => (
            <a
              key={link.tab}
              role="menuitem"
              href={`${item.to}?tab=${link.tab}`}
              className={`nav-sub-item ${isActive && currentTab === link.tab ? 'is-current' : ''}`}
              onClick={(event) => { event.preventDefault(); go(link.tab) }}
            >
              <TilePicture name={link.picture} className="nav-sub-picture" />
              <span>{link.tab === 'requests' ? 'Requests' : 'Configuration'}</span>
              {link.tab === 'requests' && badge}
            </a>
          ))}
        </div>
      )}

      {flyout && createPortal(
        <div
          className="nav-flyout"
          role="menu"
          aria-label="Game Credit"
          style={{ top: flyout.top - 8, left: flyout.left }}
          onMouseEnter={() => window.clearTimeout(closeTimer.current)}
          onMouseLeave={closeSoon}
          onKeyDown={(event) => { if (event.key === 'Escape') { setFlyout(null); anchorRef.current?.focus() } }}
        >
          <p className="nav-flyout-title">Game Credit</p>
          {GAME_CREDIT_LINKS.map((link) => (
            <a
              key={link.tab}
              role="menuitem"
              href={`${item.to}?tab=${link.tab}`}
              className={`nav-flyout-item ${isActive && currentTab === link.tab ? 'is-current' : ''}`}
              onClick={(event) => { event.preventDefault(); go(link.tab) }}
              onBlur={(event) => { if (!event.currentTarget.parentElement.contains(event.relatedTarget)) closeSoon() }}
            >
              <TilePicture name={link.picture} className="nav-sub-picture" />
              <span className="nav-flyout-text"><b>{link.label}</b><small>{link.hint}</small></span>
              {link.tab === 'requests' && badge}
            </a>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}
