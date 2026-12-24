// The letters in an avatar without a picture: the first letter of the first two words of the
// name. The community feed's server code (communityFeed.js) follows the same rule.
export function initials(name, empty = '?') {
  const parts = String(name || '').replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).filter(Boolean)
  return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase() || empty
}
