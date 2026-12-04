export const HOME_PATH = '/FreeplayKingz'

export function isHomePath(pathname) {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return normalized === '/' || normalized === '/home' || normalized === HOME_PATH.toLowerCase()
}
