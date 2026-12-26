export const HOME_PATH = '/FreeplayKingz'

export function isHomePath(pathname) {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return normalized === '/' || normalized === '/home' || normalized === HOME_PATH.toLowerCase()
}

// Pages that fill the screen by themselves, without the header, menus and bottom bar.
export function isFullScreenPage(pathname) {
  return /^\/customer\/(choose-room|games\/[^/]+)\/*$/i.test(pathname)
}
