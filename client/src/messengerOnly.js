// Staff accounts that can open nothing but the messenger (Damian's VAs, 2026-12-29). The server
// refuses them everything else; here the other pages and menu items are left out.
export const MESSENGER_HOME = '/basic-user/chat'
const PAGES = [MESSENGER_HOME, '/basic-user/settings']

export const isMessengerPage = (path) => PAGES.includes(String(path || '').replace(/\/+$/, '').toLowerCase())
