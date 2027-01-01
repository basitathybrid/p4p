// Turns the audit log's records into plain words (SupervisorAuditLog.jsx).

const WORDS = { id: 'ID', ids: 'IDs', payfe: 'PayFe', csv: 'CSV', p3m: 'P3M' }
const NAMES = { bytes: 'Picture size', playerId: 'Player ID', playerMobileId: 'Mobile ID', fullName: 'Name', newPhone: 'New number', roomCode: 'Gameroom ID', gameRoom: 'Game room', newTier: 'New tier', pointsLost: 'Points lost', eventKey: '' }
const TARGETS = { customer: 'Player', basic_user: 'Basic user', supervisor: 'Supervisor' }

const TYPED = new Set(['username', 'name', 'title', 'message', 'text', 'nickname', 'author', 'fileName', 'plannedBy'])

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// "playerMobileId" and "tier_configuration" both become words.
export function plainWords(key) {
  const words = String(key ?? '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase().split(/\s+/)
  const text = words.map((word) => WORDS[word] || word).join(' ').replace(/\bcustomer/g, 'player')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const nameOf = (key) => NAMES[key] ?? plainWords(key)

export function phoneText(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : String(value ?? '')
}

function valueText(key, value) {
  if (value === null || value === undefined || value === '') return 'empty'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (key === 'bytes') return `${Math.max(1, Math.round(Number(value) / 1024)).toLocaleString('en-US')} KB`
  if (Array.isArray(value)) return value.length ? value.map((item) => (isObject(item) ? objectText(item) : valueText('', item))).join(', ') : 'none'
  if (isObject(value)) return objectText(value)
  const text = String(value)
  // What a person typed stays exactly as it is.
  if (TYPED.has(key)) return text
  if (/^1\d{10}$/.test(text)) return phoneText(text)
  if (text === 'play4poker') return '4 King Poker'
  return /^[a-z]+([_-][a-z]+)+$/.test(text) ? plainWords(text) : text
}

// { name: 'Silver', minimum: 500 } is "Silver 500".
const objectText = (value) => (typeof value.name === 'string' && Object.keys(value).length === 2)
  ? `${value.name} ${Object.entries(value).filter(([key]) => key !== 'name').map(([key, item]) => valueText(key, item)).join('')}`
  : Object.entries(value).map(([key, item]) => `${nameOf(key)} ${valueText(key, item)}`).join(', ')

const isChange = (value) => isObject(value) && 'to' in value && Object.keys(value).every((key) => key === 'from' || key === 'to')

// One line for each thing that is different before and after.
function changed(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({ name: nameOf(key), from: valueText(key, before[key]), to: valueText(key, after[key]) }))
}

// The details as lines: { name, value } or { name, from, to }.
export function auditLines(details) {
  let data = details
  if (typeof data === 'string') {
    try { data = JSON.parse(data) } catch { return data ? [{ name: '', value: data }] : [] }
  }
  if (!isObject(data)) return []
  const { from, to, before, after, changes, ...rest } = data
  const lines = []
  if (to !== undefined) lines.push({ name: 'Changed', from: valueText('', from), to: valueText('', to) })
  else if (from !== undefined) lines.push({ name: 'From', value: valueText('', from) })
  if (isObject(before) && isObject(after)) lines.push(...changed(before, after))
  else if (before !== undefined && after !== undefined) lines.push({ name: 'Changed', from: valueText('', before), to: valueText('', after) })
  else if (before !== undefined) lines.push({ name: 'Before', value: valueText('', before) })
  else if (after !== undefined) lines.push({ name: 'After', value: valueText('', after) })
  const parts = isObject(changes) ? { ...changes, ...rest } : { ...(changes === undefined ? {} : { changes }), ...rest }
  Object.entries(parts).forEach(([key, value]) => {
    if (nameOf(key) === '') return
    // The banners' own numbers in the database say nothing to a reader.
    if (key === 'order' && Array.isArray(value) && value.every((id) => /^\d+$/.test(id))) return
    if (isChange(value)) lines.push({ name: nameOf(key), from: valueText(key, value.from), to: valueText(key, value.to) })
    else lines.push({ name: nameOf(key), value: valueText(key, value) })
  })
  return lines
}

export function targetText({ targetType, targetId }) {
  const type = TARGETS[targetType] || plainWords(targetType)
  if (!targetId) return type
  if (targetType === 'customer') return `${type} ${phoneText(targetId)}`
  return /^\d+$/.test(targetId) ? `${type} ${targetId}` : `${type}: ${plainWords(targetId)}`
}

const ROLES = { customer: 'Player', basic: 'Basic user', basic_user: 'Basic user', system: '' }
export const roleText = (role) => ROLES[role] ?? plainWords(role)

// The colour of an entry: something taken away or refused, something allowed, or just a change.
export function auditTone(action) {
  if (/(delete|reject|declin|removed|block(?!_lifted)|taken|_off$|stopped|cancel|left_room|hidden)/.test(action || '')) return 'stop'
  if (/(approved|created|given|added|_on$|started|completed|shown|unlocked|allowed|lifted|winner)/.test(action || '')) return 'good'
  return 'plain'
}

const ICONS = [
  [/phone/, 'phone'], [/viewed/, 'eye'], [/export|csv|upload/, 'download'], [/delete|removed/, 'trash'], [/reject|declin|block/, 'x'],
  [/message|chat|reply|comment|post/, 'message'], [/staff|application|player/, 'user'], [/tier/, 'crown'], [/birthday|promo|reward|championship|referral/, 'gift'],
  [/credit|cashback|payfe/, 'money'], [/banner|picture|logo/, 'image'], [/game/, 'controller'], [/edited|changed|updated/, 'edit'],
]
export const auditIcon = (action) => (ICONS.find(([pattern]) => pattern.test(action || '')) || [null, 'audit'])[1]

// "Today", "Yesterday" or the date, in the time zone of the person who looks.
export function dayText(value, now = new Date()) {
  const day = new Date(value)
  const start = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((start(now) - start(day)) / 86400000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
export const timeText = (value) => new Date(value).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
