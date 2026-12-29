// The banner stays at the top of every player page, and it is the same one all the time, so it
// doesn't move or start again when the player opens another page. On the home page the community
// name is under it; the chat and the profile have none, nor the account request, which
// has its own, nor Add Gameroom (Damian, 2026-12-28), nor
// Birthday Rewards and the Referral Championship (Damian, 2026-12-29).
const WITHOUT_BANNER = ['/customer', '/customer/chat', '/customer/profile', '/customer/request-account', '/customer/join-room', '/customer/birthday', '/customer/championship']

const clean = (pathname) => String(pathname || '').toLowerCase().replace(/\/+$/, '')

export const isPlayerHome = (pathname) => clean(pathname) === '/customer'

export function showsPageBanner(pathname) {
  const path = clean(pathname)
  return path.startsWith('/customer') && !WITHOUT_BANNER.includes(path)
}
