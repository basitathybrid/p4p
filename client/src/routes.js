export const HOME_PATH = '/'
// The home page's address until December 2026: links already shared with it still open the home page.
export const OLD_HOME_PATHS = ['/home', '/freeplaykingz']

export function isHomePath(pathname) {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return normalized === HOME_PATH || OLD_HOME_PATHS.includes(normalized)
}

// Where a player waiting for approval ends up from any page of that game room (null: may stay).
// Someone approved has nothing to do on the waiting page.
export function waitingRedirect(pathname, waiting) {
  const page = pathname.toLowerCase().replace(/\/+$/, '')
  if (!waiting) return page === '/customer/waiting' ? '/customer' : null
  return ['/customer/waiting', '/customer/choose-room', '/customer/join-room', '/customer/request-account', '/customer/game-logins'].includes(page) ? null : '/customer/waiting'
}

// The same for an account disabled after 30 days without a load: its Home (the "I'm sorry" sign, with the
// messenger), claiming points, the game logins the staff send in the chat, and the list of game rooms.
export function disabledRedirect(pathname) {
  const page = pathname.toLowerCase().replace(/\/+$/, '')
  if (['/customer', '/customer/choose-room', '/customer/join-room', '/customer/game-logins', '/customer/game-credit'].includes(page)) return null
  return page === '/customer/chat' ? '/customer?chat=1' : '/customer'
}

// Pages that fill the screen by themselves, without the header, menus and bottom bar.
export function isFullScreenPage(pathname) {
  return /^\/customer\/(choose-room|waiting|games\/[^/]+)\/*$/i.test(pathname)
}
