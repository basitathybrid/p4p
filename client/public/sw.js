// Only for notifications while Play4Perks is closed. On purpose it never touches pages or files
// (no "fetch" here), so nobody can get stuck on an old version of the app.
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('push', (event) => {
  let message = {}
  try { message = event.data.json() } catch { /* shown without words of its own */ }
  event.waitUntil(self.registration.showNotification(message.title || 'Play4Perks', {
    body: message.body || 'You have a new update.',
    icon: '/images/app-icon-192.png',
    badge: '/images/notification-badge.png',
    tag: message.tag,
    renotify: Boolean(message.tag),
    data: { url: message.url },
  }))
})

// A tap opens the right page: in Play4Perks if it is open already, else in a new window.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  // A player's pages, a supervisor's or a basic user's.
  const areaOf = (path) => /^\/(customer|supervisor|basic-user)(\/|$)/.exec(path)?.[1]
  let url = new URL('/customer', self.location.origin)
  try {
    const asked = new URL(event.notification.data.url, self.location.origin)
    if (asked.origin === self.location.origin && areaOf(asked.pathname)) url = asked
  } catch { /* the home page */ }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const open = windows.find((client) => areaOf(new URL(client.url).pathname) === areaOf(url.pathname))
    if (!open) return self.clients.openWindow(url.href)
    open.postMessage({ type: 'p4p-open', path: url.pathname + url.search })
    return open.focus()
  })())
})
