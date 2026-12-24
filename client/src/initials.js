// The letters in an avatar without a picture: the first letter of the first and the last word of
// the name. The community feed only shows "Sara K." for Sara Khan, so this rule gives the same
// letters there. Its server code (communityFeed.js) follows the same rule.
export function initials(name, empty = '?') {
  const words = String(name || '').trim().split(/\s+/)
  const first = words[0].match(/\p{L}/u)?.[0] || ''
  const last = words.length > 1 ? words[words.length - 1].match(/^\p{L}/u)?.[0] || '' : ''
  return (first + last).toUpperCase() || empty
}
