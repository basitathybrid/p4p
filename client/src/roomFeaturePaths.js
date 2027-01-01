// Which page belongs to which game room feature, so menus, tiles and pages can be hidden
// when the platform owner switches a feature off.

// Each page and the feature it belongs to. A page that is not listed is always shown, like ID
// Verifications: new players need the ID check in every game room.
const FEATURE_PATHS = [
  ['daily_missions', ['/customer/missions', '/supervisor/missions', '/basic-user/missions']],
  ['game_credit', ['/customer/game-credit', '/supervisor/game-credit', '/basic-user/game-credit', '/basic-user/game-credit-configuration']],
  ['game_accounts', ['/customer/request-account', '/customer/game-logins', '/supervisor/game-accounts', '/basic-user/game-accounts']],
  ['birthday_freeplay', ['/customer/birthday', '/supervisor/birthday-freeplay', '/basic-user/birthday-freeplay']],
  ['referrals', ['/customer/refer', '/supervisor/referrals', '/basic-user/referrals']],
  // The player's page is not listed: it goes back home by itself while no promo is on.
  ['promos', ['/supervisor/promos', '/basic-user/promos']],
  ['daily_spin', ['/supervisor/daily-spin', '/basic-user/daily-spin']],
  ['monthly_board', ['/supervisor/monthly-leaderboard']],
  ['cashback', ['/customer/cashback', '/supervisor/cashback', '/basic-user/cashback']],
  ['game_lounge', ['/supervisor/lounge-reports', '/basic-user/lounge-reports']],
  ['community_feed', ['/customer/feed', '/supervisor/community', '/basic-user/community']],
  ['support_chat', ['/customer/chat', '/supervisor/chat', '/supervisor/incident-reports', '/supervisor/strikes', '/basic-user/incident-reports', '/basic-user/chat']],
]

export function featureForPath(to) {
  const path = String(to || '').split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '')
  for (const [feature, prefixes] of FEATURE_PATHS) {
    if (prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return feature
  }
  return null
}

// A feature counts as on until the server says it is off.
export function isOn(features, key) {
  return !key || features?.[key] !== false
}

// The game room uses the website's LiveChat, so players see our own chat locked ("Coming soon").
// Unlike the others this one counts as off until the server says it is on.
export function isChatLocked(features) {
  return features?.live_chat === true
}

// Whether a page opens. Without Birthday Rewards its menu item and tile are gone, but the page still
// opens, for the ID check alone.
export function mayOpenRoomPage(features, to) {
  return isPathOn(features, to) || featureForPath(to) === 'birthday_freeplay' && String(to).toLowerCase().startsWith('/customer/')
}

export function isPathOn(features, to) {
  return isOn(features, featureForPath(to))
}
