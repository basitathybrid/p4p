const ROOT_URL = window.__APP_CONFIG__?.API_URL
  ? (window.__APP_CONFIG__.API_URL.endsWith('/') ? window.__APP_CONFIG__.API_URL : `${window.__APP_CONFIG__.API_URL}/`)
  : 'http://localhost:5000/api/';

const config = {
  REST_API: {
    Auth: {
      Login: `${ROOT_URL}auth/login`,
      Session: `${ROOT_URL}auth/session`,
      ForgotPasswordCode: `${ROOT_URL}auth/forgot-password/code`,
      ForgotPasswordReset: `${ROOT_URL}auth/forgot-password/reset`,
      ChangePassword: `${ROOT_URL}auth/change-password`,
    },
    Notifications: {
      List: `${ROOT_URL}notifications`,
      MarkRead: (id) => `${ROOT_URL}notifications/${encodeURIComponent(id)}/read`,
      MarkAllRead: `${ROOT_URL}notifications/read-all`,
    },
    Support: {
      Base: `${ROOT_URL}support`,
    },
    Birthday: {
      Options: `${ROOT_URL}birthday/options`,
      Me: `${ROOT_URL}birthday/me`,
      Upload: `${ROOT_URL}birthday/me/verification`,
      StartCheck: `${ROOT_URL}birthday/me/id-check/start`,
      RefreshCheck: `${ROOT_URL}birthday/me/id-check/refresh`,
      Verifications: `${ROOT_URL}birthday/verifications`,
      VerificationImage: (id) => `${ROOT_URL}birthday/verifications/${encodeURIComponent(id)}/image`,
      Approve: (id) => `${ROOT_URL}birthday/verifications/${encodeURIComponent(id)}/approve`,
      Reject: (id) => `${ROOT_URL}birthday/verifications/${encodeURIComponent(id)}/reject`,
      Freeplay: `${ROOT_URL}birthday/freeplay`,
      Give: (id) => `${ROOT_URL}birthday/freeplay/${encodeURIComponent(id)}/give`,
      Birthdays: `${ROOT_URL}birthday/birthdays`,
      ChangeBirthday: (phone) => `${ROOT_URL}birthday/birthdays/${encodeURIComponent(phone)}`,
    },
    GameCredit: {
      Me: `${ROOT_URL}game-credit/me`,
      Request: `${ROOT_URL}game-credit/me/requests`,
      Cancel: (id) => `${ROOT_URL}game-credit/me/requests/${encodeURIComponent(id)}/cancel`,
      Summary: `${ROOT_URL}game-credit/summary`,
      Requests: `${ROOT_URL}game-credit/requests`,
      Complete: (id) => `${ROOT_URL}game-credit/requests/${encodeURIComponent(id)}/complete`,
      Reject: (id) => `${ROOT_URL}game-credit/requests/${encodeURIComponent(id)}/reject`,
      Config: `${ROOT_URL}game-credit/config`,
    },
    Promos: {
      Me: `${ROOT_URL}promos/me`,
      Manage: `${ROOT_URL}promos/manage`,
      Save: (kind) => `${ROOT_URL}promos/${kind}`,
      Run: (id, day) => `${ROOT_URL}promos/runs/${id}${day ? `?day=${day}` : ''}`,
      ApproveAll: (id) => `${ROOT_URL}promos/runs/${id}/approve`,
      Award: (id, action) => `${ROOT_URL}promos/awards/${id}/${action}`,
    },
    DailySpin: {
      Me: `${ROOT_URL}spin/me`,
      Spin: `${ROOT_URL}spin`,
      Manage: `${ROOT_URL}spin/manage`,
      Settings: `${ROOT_URL}spin/settings`,
    },
    Referrals: {
      Code: (code) => `${ROOT_URL}referrals/code/${encodeURIComponent(code)}`,
      Me: `${ROOT_URL}referrals/me`,
      Manage: `${ROOT_URL}referrals/manage`,
      Settings: `${ROOT_URL}referrals/settings`,
      Change: (id, action) => `${ROOT_URL}referrals/${encodeURIComponent(id)}/${action}`,
    },
    Cashback: {
      Me: `${ROOT_URL}cashback/me`,
      Game: `${ROOT_URL}cashback/me/game`,
      Manage: `${ROOT_URL}cashback/manage`,
      Summary: `${ROOT_URL}cashback/summary`,
      Settings: `${ROOT_URL}cashback/settings`,
      Payments: `${ROOT_URL}cashback/payments`,
      Undo: (id) => `${ROOT_URL}cashback/payments/${encodeURIComponent(id)}/undo`,
    },
    Lounge: {
      Games: `${ROOT_URL}lounge/games`,
      Messages: `${ROOT_URL}lounge/messages`,
      Reports: `${ROOT_URL}lounge/reports`,
      ResolveReport: (messageId) => `${ROOT_URL}lounge/reports/${encodeURIComponent(messageId)}/resolve`,
      Ban: (phone) => `${ROOT_URL}lounge/bans/${encodeURIComponent(phone)}`,
    },
    Customer: {
      Session: `${ROOT_URL}customer/session`,
      Transactions: `${ROOT_URL}customer/transactions`,
      Profile: `${ROOT_URL}customer/profile`,
      ProfilePicture: `${ROOT_URL}customer/profile-picture`,
      Missions: `${ROOT_URL}customer/missions`,
    },
    Basic: {
      Profile: `${ROOT_URL}basic/profile`,
      ProfilePicture: `${ROOT_URL}basic/profile-picture`,
      Customers: `${ROOT_URL}basic/customers`,
      Summary: `${ROOT_URL}basic/summary`,
    },
    Supervisor: {
      Profile: `${ROOT_URL}supervisor/profile`,
      ProfilePicture: `${ROOT_URL}supervisor/profile-picture`,
      Customers: `${ROOT_URL}supervisor/customers`,
      MissionRewards: (phone) => `${ROOT_URL}supervisor/customers/${encodeURIComponent(phone)}/mission-rewards`,
      AuditLogs: `${ROOT_URL}supervisor/audit-logs`,
      Transactions: `${ROOT_URL}supervisor/transactions`,
      TierConfiguration: `${ROOT_URL}supervisor/tier-configuration`,
      Missions: `${ROOT_URL}supervisor/missions`,
    },
    Signup: {
      Request: `${ROOT_URL}signup/request`,
      Verify: `${ROOT_URL}signup/verify`,
    },
    Review: {
      Applications: `${ROOT_URL}review/applications`,
      GetApplicationByPhone: (phone) => `${ROOT_URL}review/applications/${phone}`,
      SubmitDecision: (phone) => `${ROOT_URL}review/applications/${phone}/decision`,
    },
    Internal: {
      CustomerProfile: (phone) => `${ROOT_URL}internal/customers/${encodeURIComponent(phone)}/profile`,
      CustomerStatus: (phone) => `${ROOT_URL}internal/customers/${encodeURIComponent(phone)}/status`,
    },
    Uploads: {
      Transactions: `${ROOT_URL}uploads/transactions`,
      History: `${ROOT_URL}supervisor/uploads`,
    },
    Tiers: {
      Thresholds: `${ROOT_URL}tier-thresholds`,
      Period: `${ROOT_URL}tier-period`,
      CustomerTier: (phone) => `${ROOT_URL}review/customers/${encodeURIComponent(phone)}/tier`,
      ManualTiers: `${ROOT_URL}review/customers/manual-tiers`,
      RevertCustomerTier: (phone) => `${ROOT_URL}review/customers/${encodeURIComponent(phone)}/tier/revert`,
      Welcome: `${ROOT_URL}supervisor/tier-welcome`,
      WelcomeStart: `${ROOT_URL}supervisor/tier-welcome/start`,
      WelcomeStop: `${ROOT_URL}supervisor/tier-welcome/stop`,
    },
    Feed: {
      Base: `${ROOT_URL}feed`,
    },
    GameRooms: {
      // Public: the name of a game room from its game room ID.
      Lookup: (code) => `${ROOT_URL}game-rooms/${encodeURIComponent(code)}`,
      Mine: `${ROOT_URL}customer/game-rooms`,
      Switch: (id) => `${ROOT_URL}customer/game-rooms/${encodeURIComponent(id)}/switch`,
      Join: `${ROOT_URL}customer/game-rooms/join`,
    },
    Features: {
      Mine: `${ROOT_URL}features`,
      Rooms: `${ROOT_URL}features/rooms`,
      Switch: (roomId, feature) => `${ROOT_URL}features/rooms/${encodeURIComponent(roomId)}/${encodeURIComponent(feature)}`,
    },
    PayfeSync: {
      Status: `${ROOT_URL}payfe-sync/status`,
      Run: `${ROOT_URL}payfe-sync/run`,
      Compare: (roomId, from, to) => `${ROOT_URL}payfe-sync/compare?roomId=${encodeURIComponent(roomId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      Transactions: (roomId) => `${ROOT_URL}payfe-sync/transactions?roomId=${encodeURIComponent(roomId)}&limit=50`,
      Rewards: (roomId) => `${ROOT_URL}payfe-sync/rooms/${encodeURIComponent(roomId)}/rewards`,
    },
    Staff: {
      List: `${ROOT_URL}staff`,
      RoomLink: `${ROOT_URL}staff/room-link`,
      ResetPassword: (role, id) => `${ROOT_URL}staff/${encodeURIComponent(role)}/${encodeURIComponent(id)}/reset-password`,
      Active: (role, id) => `${ROOT_URL}staff/${encodeURIComponent(role)}/${encodeURIComponent(id)}/active`,
      Item: (role, id) => `${ROOT_URL}staff/${encodeURIComponent(role)}/${encodeURIComponent(id)}`,
    },
    Games: {
      Order: `${ROOT_URL}games/order`,
      ManageOrder: `${ROOT_URL}games/manage/order`,
    },
    RoomLogo: {
      Manage: `${ROOT_URL}room-logo/manage`,
      Image: (roomId, version) => `${ROOT_URL}room-logo/${encodeURIComponent(roomId)}/image?v=${encodeURIComponent(version)}`,
    },
    Banners: {
      List: `${ROOT_URL}banners`,
      Image: (id, version) => `${ROOT_URL}banners/${encodeURIComponent(id)}/image?v=${encodeURIComponent(version)}`,
      Access: `${ROOT_URL}banners/access`,
      Manage: `${ROOT_URL}banners/manage`,
      ManageItem: (id) => `${ROOT_URL}banners/manage/${encodeURIComponent(id)}`,
      ReplaceImage: (id) => `${ROOT_URL}banners/manage/${encodeURIComponent(id)}/image`,
      Order: `${ROOT_URL}banners/manage/order`,
      CommunityName: `${ROOT_URL}banners/manage/community-name`,
    },
  },
}

export default config
