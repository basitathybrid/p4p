// The decisions of live.js, on their own so they can be tested.

const IDLE_MS = 60000

// The files a page of the app starts with, from its HTML. Their names change with every new version.
export function versionOf(html) {
  const found = []
  for (const [tag] of String(html).matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    const file = tag.match(/\b(?:src|href)="(?:https?:\/\/[^/"]+)?(\/assets\/index-[^"?]+\.(?:js|css))"/i)?.[1]
    if (file && (/type="module"/i.test(tag) || /rel="stylesheet"/i.test(tag)) && !found.includes(file)) found.push(file)
  }
  return found.sort()
}

// `found` is empty when the answer was not the app's page.
export const isNewVersion = (running, found) => found.some((file) => file.endsWith('.js')) && found.some((file) => !running.includes(file))

// reason: 'back' to the app, another 'page', 'idle' for a while, or a part of the old version is gone ('broken').
export function mayReload({ reason, busy, idleMs, seenMs, wait }) {
  if (reason === 'broken') return true
  if (busy) return false
  return reason === 'idle' ? idleMs >= IDLE_MS && seenMs >= wait : true
}
