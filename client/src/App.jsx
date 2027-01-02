import { useEffect, useLayoutEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom'
import './App.css'
import './liveliness.css'
import config from './config'
import { rememberRoomLink, roomVisits } from './gameRooms'
import { askForGameRoom, mustChooseGameRoom } from './roomChoice'
import { CustomerPage, CustomerTransactionsPage } from './components/pages/CustomerDashboard'
import { BasicUserPage } from './components/pages/BasicUserDashboard'
import { BasicApprovalsPage, SupervisorApprovalsPage } from './components/pages/MembersApproval'
import {
  SupervisorCustomersPage,
  SupervisorPage,
  SupervisorUploadsPage,
} from './components/pages/SupervisorDashboard'
import { SupervisorAuditPage, SupervisorTransactionsPage, SupervisorTierPage } from './components/pages/SupervisorRecords'
import { CustomerCashbackPage, SupervisorCashbackPage } from './components/pages/Cashback'
import { CustomerReferPage, SupervisorReferralsPage } from './components/pages/Referrals'
import { CustomerChampionshipPage } from './components/pages/Championship'
import { CustomerPromosPage, SupervisorPromosPage } from './components/pages/Promos'
import { SupervisorDailySpinPage } from './components/pages/SupervisorDailySpin'
import { SupervisorInactivePage } from './components/pages/SupervisorInactive'
import { SupervisorMonthlyBoardPage } from './components/pages/SupervisorMonthlyBoard'
import { BasicMissionsPage, CustomerMissionsPage, SupervisorMissionsPage } from './components/pages/DailyMissions'
import { CustomerGamesPage } from './components/pages/PopularGames'
import { CustomerGamePlayPage } from './components/pages/GamePlay'
import { SupervisorLoungeReportsPage } from './components/pages/LoungeReports'
import { CustomerBirthdayPage, SupervisorIdVerificationsPage, SupervisorBirthdayFreeplayPage } from './components/pages/BirthdayFreeplay'
import { GameLoginsPage } from './components/pages/GameLogins'
import { installForget, manifestFor, matchHomeScreenIcon } from './installApp'
import { RequestAccountPage } from './components/pages/RequestAccount'
import { SupervisorGameAccountsPage } from './components/pages/SupervisorGameAccounts'
import { CustomerGameCreditPage, SupervisorGameCreditPage, BasicGameCreditConfigPage } from './components/pages/GameCredit'
import { CustomerRulesPage, RulesPage } from './components/pages/Rules'
import { CustomerSignupPage } from './components/pages/CustomerSignup'
import { CustomerLoginPage } from './components/pages/CustomerLogin'
import { ChooseGameRoomPage, JoinGameRoomPage } from './components/pages/CustomerGameRooms'
import { SupervisorLoginPage } from './components/pages/SupervisorLogin'
import { SetPasswordPage } from './components/pages/SetPassword'
import { BasicUserLoginPage } from './components/pages/BasicUserLogin'
import { SupervisorBannersPage } from './components/pages/SupervisorBanners'
import { SupervisorGamesPage } from './components/pages/SupervisorGames'
import { SupervisorSignupProblemsPage } from './components/pages/SignupProblems'
import { SupervisorScanPage } from './components/pages/SupervisorScan'
import { CustomerFeedPage, CustomerFeedPostPage, CustomerNewPostPage, SupervisorFeedPostPage } from './components/feed/CustomerFeed'
import { SupervisorCommunityPage } from './components/feed/SupervisorCommunity'
import { SupportChatPage } from './components/pages/SupportChat'
import Home from './pages/Home'
import { endAnonymousSupportSession } from './anonymousSupportSession'
import { HOME_PATH, isFullScreenPage, disabledRedirect, isHomePath, OLD_HOME_PATHS, waitingRedirect } from './routes'
import { MESSENGER_HOME, isMessengerPage } from './messengerOnly'
import { AppLayout, PlainLayout } from './components/layout/AppLayout'
import { GlobalLoader } from './components/ui/GlobalLoader'
import { openPlace } from './scrollPlace'
import { isChat, onAway } from './awayTooLong'
import { forgetCustomerData } from './customerCache'
import { trackPageView } from './analytics'
import { pageOpened, useRefreshes } from './live'
import { StaffAccessContext, mayOpenPage, useStaffAccess, worksHere } from './staffAccess'
import { WaitingRoomPage } from './components/pages/WaitingRoom'
import { DisabledHome } from './components/pages/DisabledHome'
import { isChatLocked, mayOpenRoomPage, useRoomFeatures } from './roomFeatures'
import LiveChatButton from './components/ui/LiveChatButton'
import { openLiveChat } from './liveChat'
import { GorillaShow } from './components/ui/GorillaShow'
import { StartAtRoomList } from './components/ui/StartAtRoomList'
import { SupervisorFeaturesPage } from './components/pages/SupervisorFeatures'
import { SupervisorPayfeSyncPage } from './components/pages/SupervisorPayfeSync'
import { SignupChoicePage } from './components/pages/SignupChoice'
import { GameroomSignupPage } from './components/pages/GameroomSignup'
import { SupervisorFeatureRequestsPage } from './components/pages/SupervisorFeatureRequests'
import { SupervisorAnalyticsPage } from './components/pages/SupervisorAnalytics'
import { SupervisorIncidentReportsPage } from './components/pages/SupervisorIncidentReports'
import { SupervisorStrikesPage } from './components/pages/SupervisorStrikes'
import { SupervisorMessagesPage } from './components/pages/SupervisorMessages'
import { SupervisorStaffPage } from './components/pages/SupervisorStaff'

// A client's room link, /r/<game room ID>: remembered, then on to sign-up for that room.
function RoomLink() {
  const { roomCode } = useParams()
  const code = rememberRoomLink(roomCode)
  return <Navigate to={code ? `/signup?room=${code}` : '/signup'} replace />
}

// Each dashboard (customer, supervisor, basic user) keeps its own token, so a person can
// stay signed in to several of them in different tabs at once. Only that dashboard's own
// token is checked here: signing in to another dashboard no longer signs this one out.
// A player who opens another game room gets all of it anew (roomVisits).
function ProtectedRoute(props) {
  return <SignedInRoute key={props.allowedRole === 'customer' ? `room-${roomVisits()}` : props.allowedRole} {...props} />
}

function SignedInRoute({ children, allowedRole }) {
  const { pathname } = useLocation()
  const tokenKey = allowedRole === 'supervisor'
    ? 'p4p_supervisor_token'
    : allowedRole === 'basic'
      ? 'p4p_basic_token'
      : 'p4p_customer_token'
  const token = localStorage.getItem(tokenKey)
  const [authStatus, setAuthStatus] = useState(token ? 'checking' : 'invalid')
  const [waiting, setWaiting] = useState(false)
  const [disabled, setDisabled] = useState(false)
  const [messengerOnly, setMessengerOnly] = useState(false)
  // What the room's master lets this basic user open; asked again when the master changes something.
  const [access, setAccess] = useState(null)
  const refreshes = useRefreshes()
  // A player's too: their account may be disabled, or open again.
  const accessChecks = allowedRole === 'supervisor' ? 0 : refreshes
  const loginPath = allowedRole === 'supervisor' ? '/supervisorlogin' : allowedRole === 'basic' ? '/basicuserlogin' : '/login'

  useEffect(() => {
    if (!token) {
      setAuthStatus('invalid')
      return undefined
    }

    // Only the server's own "no" signs a person out. While it does not answer (no connection, or a new
    // version is being installed) it is asked again.
    let again = 0
    const controller = new AbortController()
    const check = () => fetch(config.REST_API.Auth.Session, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null)
        // The room's master switched this staff account off, or the game room was frozen: say so
        // on the login page.
        if (response.status === 401 && ['ACCOUNT_OFF', 'ROOM_FROZEN', 'NUMBER_CHANGED', 'PHONE_BANNED'].includes(data?.code)) window.sessionStorage.setItem('p4p_login_notice', data.message)
        if (response.ok && data?.role === allowedRole) {
          setWaiting(Boolean(data.waiting))
          setDisabled(Boolean(data.disabled))
          setMessengerOnly(Boolean(data.messengerOnly))
          setAccess((current) => (String(current || '') === String(data.access || '') ? current : data.access || null))
          setAuthStatus('valid')
          return
        }
        if (![401, 403].includes(response.status) && !(response.ok && data?.role)) throw new Error('No answer.')
        if (controller.signal.aborted) return
        localStorage.removeItem(tokenKey)
        if (localStorage.getItem('p4p_user_role') === allowedRole) {
          localStorage.removeItem('p4p_user_role')
        }
        setAuthStatus('invalid')
      })
      .catch(() => { if (!controller.signal.aborted) again = window.setTimeout(check, 3000) })
    check()

    return () => { controller.abort(); window.clearTimeout(again) }
  }, [allowedRole, token, tokenKey, accessChecks])

  if (authStatus === 'invalid') return <Navigate to={loginPath} replace />
  if (authStatus !== 'valid') return <GlobalLoader message="Loading..." />

  if (allowedRole === 'customer' && mustChooseGameRoom(pathname)) return <Navigate to="/customer/choose-room" replace />

  if (allowedRole === 'customer') {
    const elsewhere = disabled ? disabledRedirect(pathname) : waitingRedirect(pathname, waiting)
    if (elsewhere) return <Navigate to={elsewhere} replace />
    if (disabled && /^\/customer\/*$/i.test(pathname)) return <DisabledHome />
    // No menus while waiting or disabled: only a way back.
    if ((waiting || disabled) && !isFullScreenPage(pathname)) {
      return (
        <PlainLayout route="customer">
          <main className="choose-room-shell">
            <div className="waiting-join">
              {children}
              {/join-room/i.test(pathname)
                ? <Link to="/customer/choose-room" className="choose-room-join">Your game rooms</Link>
                : <Link to={disabled ? '/customer' : '/customer/waiting'} className="choose-room-join">Back</Link>}
            </div>
          </main>
        </PlainLayout>
      )
    }
  }

  if (messengerOnly && !isMessengerPage(pathname)) return <Navigate to={MESSENGER_HOME} replace />
  if (!mayOpenPage(access, pathname)) return <Navigate to="/basic-user" replace />

  // One header and menu for all pages of a dashboard: they stay put while the page inside changes.
  const page = (
    <StaffAccessContext.Provider value={access}><FeatureGate role={allowedRole}>
      {isFullScreenPage(pathname) ? children : <AppLayout key={allowedRole} route={allowedRole} messengerOnly={messengerOnly}>{children}</AppLayout>}
    </FeatureGate></StaffAccessContext.Provider>
  )
  return allowedRole === 'customer' ? <StartAtRoomList home={/^\/customer\/*$/i.test(pathname)}>{page}</StartAtRoomList> : page
}

// A basic user's page: as supervisors have it where the master gave them that work, else view only.
function Either({ work, view }) {
  const { pathname } = useLocation()
  return worksHere(useStaffAccess(), pathname) ? work : view
}

// A page whose feature the platform owner switched off for this game room (an old link or
// bookmark) shows a short notice instead; the server refuses its data either way.
function FeatureGate({ role, children }) {
  const { pathname } = useLocation()
  const { features } = useRoomFeatures(role)
  if (role === 'customer' && isChatLocked(features) && /^\/customer\/chat(\/|$)/i.test(pathname)) {
    return (
      <div className="feature-off-page" role="status">
        <h1>🔒 Coming soon</h1>
        <p>This chat is not open yet. You can reach us on Live Chat.</p>
        <button type="button" onClick={openLiveChat}>Open Live Chat</button>
      </div>
    )
  }
  if (mayOpenRoomPage(features, pathname)) return children
  const home = role === 'supervisor' ? '/supervisor' : role === 'basic' ? '/basic-user' : '/customer'
  return (
    <div className="feature-off-page" role="status">
      <h1>Not available</h1>
      <p>This feature is not available here.</p>
      <Link to={home}>Back to home</Link>
    </div>
  )
}

function App() {
  const { pathname, hash, key, state } = useLocation()
  const navigationType = useNavigationType()

  // Every page opens at its top. Going back, or the staff's Home button, returns to the place where that
  // page was left; tabs and filters on the same page move nothing (scrollPlace.js).
  useLayoutEffect(() => {
    openPlace({ type: navigationType, step: key, page: pathname, hash, keepPlace: Boolean(state?.keepPlace) })
  }, [key])

  // Back after half an hour: to the sign-in page, where the face or fingerprint opens (awayTooLong.js).
  const navigate = useNavigate()
  useEffect(() => onAway(() => {
    if (!/^\/customer(\/|$)/i.test(pathname)) return
    forgetCustomerData()
    installForget()
    navigate('/login', { replace: true, state: { chat: isChat(pathname) } })
  }), [pathname, navigate])
  // The chat notification that brought them back may be heard only now: the chat opens after signing in.
  useEffect(() => {
    const tapped = ({ data }) => {
      if (data?.type !== 'p4p-open' || !isChat(data.path)) return
      if (pathname === '/login') navigate('/login', { replace: true, state: { chat: true } })
      else if (pathname === '/customer/choose-room' && mustChooseGameRoom('/customer')) askForGameRoom(true, undefined, true)
    }
    navigator.serviceWorker?.addEventListener('message', tapped)
    return () => navigator.serviceWorker?.removeEventListener('message', tapped)
  }, [pathname, navigate])

  useEffect(() => {
    if (!isHomePath(pathname)) endAnonymousSupportSession()
  }, [pathname])

  // Added to a Home Screen from a supervisor's or basic user's pages, the icon opens those again.
  const manifest = manifestFor(pathname)
  useEffect(() => matchHomeScreenIcon(manifest), [manifest])

  // Count each screen the player opens (does nothing without a GA_MEASUREMENT_ID).
  useEffect(() => {
    trackPageView(pathname)
    pageOpened()
  }, [pathname])

  return (
    <>
      <Routes>
      <Route path={HOME_PATH} element={<Home />} />
      {OLD_HOME_PATHS.map((path) => <Route key={path} path={path} element={<HomeRedirect />} />)}
      <Route path="/rules" element={<RulesPage />} />
      <Route path="/customer" element={<ProtectedRoute allowedRole="customer"><CustomerPage /></ProtectedRoute>} />
      <Route path="/customer/profile" element={<ProtectedRoute allowedRole="customer"><CustomerPage section="profile" /></ProtectedRoute>} />
      <Route path="/customer/tiers" element={<ProtectedRoute allowedRole="customer"><CustomerPage section="tiers" /></ProtectedRoute>} />
      <Route path="/customer/promos" element={<ProtectedRoute allowedRole="customer"><CustomerPromosPage /></ProtectedRoute>} />
      <Route path="/customer/cashback" element={<ProtectedRoute allowedRole="customer"><CustomerCashbackPage /></ProtectedRoute>} />
      <Route path="/customer/championship" element={<ProtectedRoute allowedRole="customer"><CustomerChampionshipPage /></ProtectedRoute>} />
      <Route path="/customer/refer" element={<ProtectedRoute allowedRole="customer"><CustomerReferPage /></ProtectedRoute>} />
      <Route path="/customer/transactions" element={<ProtectedRoute allowedRole="customer"><CustomerTransactionsPage /></ProtectedRoute>} />
      <Route path="/customer/feed" element={<ProtectedRoute allowedRole="customer"><CustomerFeedPage /></ProtectedRoute>} />
      <Route path="/customer/feed/new" element={<ProtectedRoute allowedRole="customer"><CustomerNewPostPage /></ProtectedRoute>} />
      <Route path="/customer/feed/:id" element={<ProtectedRoute allowedRole="customer"><CustomerFeedPostPage /></ProtectedRoute>} />
      <Route path="/customer/missions" element={<ProtectedRoute allowedRole="customer"><CustomerMissionsPage /></ProtectedRoute>} />
      <Route path="/customer/games" element={<ProtectedRoute allowedRole="customer"><CustomerGamesPage /></ProtectedRoute>} />
      <Route path="/customer/games/:slug" element={<ProtectedRoute allowedRole="customer"><CustomerGamePlayPage /></ProtectedRoute>} />
      <Route path="/customer/request-account" element={<ProtectedRoute allowedRole="customer"><RequestAccountPage /></ProtectedRoute>} />
      <Route path="/customer/game-logins" element={<ProtectedRoute allowedRole="customer"><GameLoginsPage /></ProtectedRoute>} />
      <Route path="/customer/game-credit" element={<ProtectedRoute allowedRole="customer"><CustomerGameCreditPage /></ProtectedRoute>} />
      <Route path="/customer/birthday" element={<ProtectedRoute allowedRole="customer"><CustomerBirthdayPage /></ProtectedRoute>} />
      <Route path="/customer/chat" element={<ProtectedRoute allowedRole="customer"><SupportChatPage role="customer" /></ProtectedRoute>} />
      <Route path="/customer/rules" element={<ProtectedRoute allowedRole="customer"><CustomerRulesPage /></ProtectedRoute>} />
      <Route path="/customer/settings" element={<ProtectedRoute allowedRole="customer"><CustomerPage /></ProtectedRoute>} />
      <Route path="/customer/choose-room" element={<ProtectedRoute allowedRole="customer"><ChooseGameRoomPage /></ProtectedRoute>} />
      <Route path="/customer/waiting" element={<ProtectedRoute allowedRole="customer"><WaitingRoomPage /></ProtectedRoute>} />
      <Route path="/customer/join-room" element={<ProtectedRoute allowedRole="customer"><JoinGameRoomPage /></ProtectedRoute>} />
      <Route path="/basic-user" element={<ProtectedRoute allowedRole="basic"><BasicUserPage /></ProtectedRoute>} />
      <Route path="/basic-user/customers" element={<ProtectedRoute allowedRole="basic"><Either work={<SupervisorCustomersPage />} view={<BasicUserPage section="customers" />} /></ProtectedRoute>} />
      <Route path="/basic-user/approvals" element={<ProtectedRoute allowedRole="basic"><BasicApprovalsPage /></ProtectedRoute>} />
      <Route path="/basic-user/tiers" element={<ProtectedRoute allowedRole="basic"><Either work={<SupervisorTierPage />} view={<BasicUserPage section="tiers" />} /></ProtectedRoute>} />
      <Route path="/basic-user/chat" element={<ProtectedRoute allowedRole="basic"><SupportChatPage role="basic" /></ProtectedRoute>} />
      <Route path="/basic-user/game-credit-configuration" element={<ProtectedRoute allowedRole="basic"><BasicGameCreditConfigPage /></ProtectedRoute>} />
      <Route path="/basic-user/missions" element={<ProtectedRoute allowedRole="basic"><Either work={<SupervisorMissionsPage />} view={<BasicMissionsPage />} /></ProtectedRoute>} />
      <Route path="/basic-user/birthday-freeplay" element={<ProtectedRoute allowedRole="basic"><Either work={<SupervisorBirthdayFreeplayPage />} view={<SupervisorBirthdayFreeplayPage role="basic" />} /></ProtectedRoute>} />
      <Route path="/basic-user/id-verifications" element={<ProtectedRoute allowedRole="basic"><Either work={<SupervisorIdVerificationsPage />} view={<SupervisorIdVerificationsPage role="basic" />} /></ProtectedRoute>} />
      {/* Supervisors' pages a master gave to a basic user (staffAccess.js). */}
      <Route path="/basic-user/signup-problems" element={<ProtectedRoute allowedRole="basic"><SupervisorSignupProblemsPage /></ProtectedRoute>} />
      <Route path="/basic-user/scan" element={<ProtectedRoute allowedRole="basic"><SupervisorScanPage /></ProtectedRoute>} />
      <Route path="/basic-user/transactions" element={<ProtectedRoute allowedRole="basic"><SupervisorTransactionsPage /></ProtectedRoute>} />
      <Route path="/basic-user/game-credit" element={<ProtectedRoute allowedRole="basic"><SupervisorGameCreditPage /></ProtectedRoute>} />
      <Route path="/basic-user/game-accounts" element={<ProtectedRoute allowedRole="basic"><SupervisorGameAccountsPage role="basic" /></ProtectedRoute>} />
      <Route path="/basic-user/cashback" element={<ProtectedRoute allowedRole="basic"><SupervisorCashbackPage /></ProtectedRoute>} />
      <Route path="/basic-user/promos" element={<ProtectedRoute allowedRole="basic"><SupervisorPromosPage /></ProtectedRoute>} />
      <Route path="/basic-user/daily-spin" element={<ProtectedRoute allowedRole="basic"><SupervisorDailySpinPage /></ProtectedRoute>} />
      <Route path="/basic-user/referrals" element={<ProtectedRoute allowedRole="basic"><SupervisorReferralsPage /></ProtectedRoute>} />
      <Route path="/basic-user/community" element={<ProtectedRoute allowedRole="basic"><SupervisorCommunityPage /></ProtectedRoute>} />
      <Route path="/basic-user/community/:id" element={<ProtectedRoute allowedRole="basic"><SupervisorFeedPostPage /></ProtectedRoute>} />
      <Route path="/basic-user/lounge-reports" element={<ProtectedRoute allowedRole="basic"><SupervisorLoungeReportsPage /></ProtectedRoute>} />
      <Route path="/basic-user/banners" element={<ProtectedRoute allowedRole="basic"><SupervisorBannersPage /></ProtectedRoute>} />
      <Route path="/basic-user/games" element={<ProtectedRoute allowedRole="basic"><SupervisorGamesPage /></ProtectedRoute>} />
      <Route path="/basic-user/messages" element={<ProtectedRoute allowedRole="basic"><SupervisorMessagesPage /></ProtectedRoute>} />
      <Route path="/basic-user/analytics" element={<ProtectedRoute allowedRole="basic"><SupervisorAnalyticsPage /></ProtectedRoute>} />
      <Route path="/basic-user/audit-logs" element={<ProtectedRoute allowedRole="basic"><SupervisorAuditPage /></ProtectedRoute>} />
      <Route path="/basic-user/incident-reports" element={<ProtectedRoute allowedRole="basic"><SupervisorIncidentReportsPage /></ProtectedRoute>} />
      <Route path="/basic-user/feature-requests" element={<ProtectedRoute allowedRole="basic"><SupervisorFeatureRequestsPage /></ProtectedRoute>} />
      <Route path="/basic-user/settings" element={<ProtectedRoute allowedRole="basic"><BasicUserPage /></ProtectedRoute>} />
      <Route path="/supervisor" element={<ProtectedRoute allowedRole="supervisor"><SupervisorPage /></ProtectedRoute>} />
      <Route path="/supervisor/approvals" element={<ProtectedRoute allowedRole="supervisor"><SupervisorApprovalsPage /></ProtectedRoute>} />
      <Route path="/supervisor/signup-problems" element={<ProtectedRoute allowedRole="supervisor"><SupervisorSignupProblemsPage /></ProtectedRoute>} />
      <Route path="/supervisor/scan" element={<ProtectedRoute allowedRole="supervisor"><SupervisorScanPage /></ProtectedRoute>} />
      <Route path="/supervisor/customers" element={<ProtectedRoute allowedRole="supervisor"><SupervisorCustomersPage /></ProtectedRoute>} />
      <Route path="/supervisor/uploads" element={<ProtectedRoute allowedRole="supervisor"><SupervisorUploadsPage /></ProtectedRoute>} />
      <Route path="/supervisor/reports" element={<Navigate to="/supervisor/approvals" replace />} />
      <Route path="/supervisor/game-credit-points" element={<Navigate to="/supervisor/game-credit" replace />} />
      <Route path="/supervisor/chat" element={<ProtectedRoute allowedRole="supervisor"><SupportChatPage role="supervisor" /></ProtectedRoute>} />
      <Route path="/supervisor/missions" element={<ProtectedRoute allowedRole="supervisor"><SupervisorMissionsPage /></ProtectedRoute>} />
      <Route path="/supervisor/audit-logs" element={<ProtectedRoute allowedRole="supervisor"><SupervisorAuditPage /></ProtectedRoute>} />
      <Route path="/supervisor/transactions" element={<ProtectedRoute allowedRole="supervisor"><SupervisorTransactionsPage /></ProtectedRoute>} />
      <Route path="/supervisor/tiers" element={<ProtectedRoute allowedRole="supervisor"><SupervisorTierPage /></ProtectedRoute>} />
      <Route path="/supervisor/banners" element={<ProtectedRoute allowedRole="supervisor"><SupervisorBannersPage /></ProtectedRoute>} />
      <Route path="/supervisor/games" element={<ProtectedRoute allowedRole="supervisor"><SupervisorGamesPage /></ProtectedRoute>} />
      <Route path="/supervisor/community" element={<ProtectedRoute allowedRole="supervisor"><SupervisorCommunityPage /></ProtectedRoute>} />
      <Route path="/supervisor/community/:id" element={<ProtectedRoute allowedRole="supervisor"><SupervisorFeedPostPage /></ProtectedRoute>} />
      <Route path="/supervisor/lounge-reports" element={<ProtectedRoute allowedRole="supervisor"><SupervisorLoungeReportsPage /></ProtectedRoute>} />
      <Route path="/supervisor/id-verifications" element={<ProtectedRoute allowedRole="supervisor"><SupervisorIdVerificationsPage /></ProtectedRoute>} />
      <Route path="/supervisor/game-accounts" element={<ProtectedRoute allowedRole="supervisor"><SupervisorGameAccountsPage /></ProtectedRoute>} />
      <Route path="/supervisor/game-credit" element={<ProtectedRoute allowedRole="supervisor"><SupervisorGameCreditPage /></ProtectedRoute>} />
      <Route path="/supervisor/birthday-freeplay" element={<ProtectedRoute allowedRole="supervisor"><SupervisorBirthdayFreeplayPage /></ProtectedRoute>} />
      <Route path="/supervisor/cashback" element={<ProtectedRoute allowedRole="supervisor"><SupervisorCashbackPage /></ProtectedRoute>} />
      <Route path="/supervisor/promos" element={<ProtectedRoute allowedRole="supervisor"><SupervisorPromosPage /></ProtectedRoute>} />
      <Route path="/supervisor/daily-spin" element={<ProtectedRoute allowedRole="supervisor"><SupervisorDailySpinPage /></ProtectedRoute>} />
      <Route path="/supervisor/referrals" element={<ProtectedRoute allowedRole="supervisor"><SupervisorReferralsPage /></ProtectedRoute>} />
      <Route path="/supervisor/messages" element={<ProtectedRoute allowedRole="supervisor"><SupervisorMessagesPage /></ProtectedRoute>} />
      <Route path="/supervisor/feature-requests" element={<ProtectedRoute allowedRole="supervisor"><SupervisorFeatureRequestsPage /></ProtectedRoute>} />
      <Route path="/supervisor/analytics" element={<ProtectedRoute allowedRole="supervisor"><SupervisorAnalyticsPage /></ProtectedRoute>} />
      <Route path="/supervisor/incident-reports" element={<ProtectedRoute allowedRole="supervisor"><SupervisorIncidentReportsPage /></ProtectedRoute>} />
      <Route path="/supervisor/strikes" element={<ProtectedRoute allowedRole="supervisor"><SupervisorStrikesPage /></ProtectedRoute>} />
      <Route path="/supervisor/staff" element={<ProtectedRoute allowedRole="supervisor"><SupervisorStaffPage /></ProtectedRoute>} />
      <Route path="/supervisor/features" element={<ProtectedRoute allowedRole="supervisor"><SupervisorFeaturesPage /></ProtectedRoute>} />
      <Route path="/supervisor/inactive-accounts" element={<ProtectedRoute allowedRole="supervisor"><SupervisorInactivePage /></ProtectedRoute>} />
      <Route path="/supervisor/double-accounts" element={<Navigate to="/supervisor/inactive-accounts" replace />} />
      <Route path="/supervisor/monthly-leaderboard" element={<ProtectedRoute allowedRole="supervisor"><SupervisorMonthlyBoardPage /></ProtectedRoute>} />
      <Route path="/supervisor/payfe-sync" element={<ProtectedRoute allowedRole="supervisor"><SupervisorPayfeSyncPage /></ProtectedRoute>} />
      <Route path="/supervisor/settings" element={<ProtectedRoute allowedRole="supervisor"><SupervisorPage /></ProtectedRoute>} />
      <Route path="/join" element={<SignupChoicePage />} />
      <Route path="/join/gameroom" element={<GameroomSignupPage />} />
      <Route path="/signup" element={<CustomerSignupPage />} />
      <Route path="/r/:roomCode" element={<RoomLink />} />
      <Route path="/login" element={<CustomerLoginPage />} />
      <Route path="/supervisorlogin" element={<SupervisorLoginPage />} />
      <Route path="/set-password" element={<SetPasswordPage />} />
      <Route path="/basicuserlogin" element={<BasicUserLoginPage />} />
      </Routes>
      <LiveChatButton />
      <GorillaShow />
    </>
  )
}

function HomeRedirect() {
  const { search, hash } = useLocation()
  return <Navigate to={{ pathname: HOME_PATH, search, hash }} replace />
}

export default App
