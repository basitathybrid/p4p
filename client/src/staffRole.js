// Supervisors' pages also open for a basic user whom the game room's master gave them (staffAccess.js), under
// /basic-user. There the same page works with the basic user's own sign-in, never a supervisor's.
const pathNow = () => (typeof window === 'undefined' ? '' : window.location.pathname)

export const onBasicPages = (path = pathNow()) => /^\/basic-user(\/|$)/i.test(path)
// 'supervisor' in a shared page means: the staff member whose pages are open.
export const tokenRole = (role, path) => (role === 'supervisor' && onBasicPages(path) ? 'basic' : role)
export const staffToken = () => window.localStorage.getItem(`p4p_${tokenRole('supervisor')}_token`)
// The same page in the menus of whoever is signed in here.
export const staffPath = (to, path) => (onBasicPages(path) ? to.replace(/^\/supervisor(?=\/|\?|$)/, '/basic-user') : to)
