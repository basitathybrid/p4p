export const HOME_PATH = '/'
// The home page's address until December 2026: links already shared with it still open the home page.
export const OLD_HOME_PATHS = ['/home', '/freeplaykingz']

export function isHomePath(pathname) {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return normalized === HOME_PATH || OLD_HOME_PATHS.includes(normalized)
}

// Pages that fill the screen by themselves, without the header, menus and bottom bar.
export function isFullScreenPage(pathname) {
  return /^\/customer\/(choose-room|games\/[^/]+)\/*$/i.test(pathname)
}
