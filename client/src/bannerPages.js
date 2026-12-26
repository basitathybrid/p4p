// The banner stays at the top of every player page. The home page places it itself, with the
// community name under it; the chat and the profile have none.
const WITHOUT_BANNER = ['/customer', '/customer/chat', '/customer/profile']

export function showsPageBanner(pathname) {
  const path = String(pathname || '').toLowerCase().replace(/\/+$/, '')
  return path.startsWith('/customer') && !WITHOUT_BANNER.includes(path)
}
