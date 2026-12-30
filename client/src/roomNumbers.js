// How the Analytics page writes and draws its numbers (SupervisorAnalytics.jsx).

// $128,450 and $1,284.50: cents only where they say something.
export function money(value) {
  const digits = Number.isInteger(value) || Math.abs(value) >= 10000 ? 0 : 2
  return `$${Number(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}
export const count = (value) => Number(value).toLocaleString('en-US')

// { text, tone } of a change in percent; null when there was nothing before to compare with.
export function changeText(change) {
  if (change === null || change === undefined) return null
  if (change === 0) return { text: '0%', tone: 'same' }
  const size = Math.abs(change).toLocaleString('en-US', { maximumFractionDigits: 1 })
  return { text: `${change > 0 ? '+' : '−'}${size}%`, tone: change > 0 ? 'up' : 'down' }
}

// Round steps from 0 to at least the highest value, at most five of them.
export function axisTicks(highest) {
  const top = Math.max(highest, 1)
  const rough = top / 5
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = Math.max(1, [1, 2, 4, 5, 10].map((part) => part * size).find((value) => value >= rough))
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, index) => index * step)
}
export function axisMoney(value, highest) {
  if (highest < 10000 || value === 0) return `$${count(value)}`
  return `$${(value / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K`
}

// Which points get a date below: the first, the last, and evenly between them.
export function labelPlaces(length, most) {
  if (length <= most) return Array.from({ length }, (_, index) => index)
  const places = Array.from({ length: most }, (_, index) => Math.round((index * (length - 1)) / (most - 1)))
  return [...new Set(places)]
}

const write = (day, options) => new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...options })
export const shortDay = (day, year = false) => write(day, { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) })
const hourOf = (at) => Number(at.slice(11, 13))
const hourText = (hour) => `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`

// A point of the chart: short below it, and longer in its box.
export const pointText = (at, unit) => (unit === 'hour' ? hourText(hourOf(at)) : shortDay(at))
export function pointTitle(at, unit) {
  if (unit === 'hour') return `${hourText(hourOf(at))} – ${hourText((hourOf(at) + 1) % 24)}`
  if (unit === 'week') return `Week from ${shortDay(at)}`
  return write(at, { weekday: 'short', month: 'short', day: 'numeric' })
}

export const rangeText = ({ from, to }) => (from === to ? shortDay(to, true) : `${shortDay(from, from.slice(0, 4) !== to.slice(0, 4))} – ${shortDay(to, true)}`)
export function beforeText({ key, days }) {
  if (key === 'today') return 'yesterday at this time'
  return days === 1 ? 'the day before' : `the ${days} days before`
}

// The parts of a ring as [start, length] of its way round, with a small gap between them.
export function ringParts(values, gap = 0.006) {
  const total = values.reduce((sum, value) => sum + value, 0)
  const space = values.filter((value) => value > 0).length > 1 ? gap : 0
  let at = 0
  return values.map((value) => {
    const part = total ? value / total : 0
    const start = at
    at += part
    return part ? [start + space / 2, Math.max(part - space, 0.002)] : [start, 0]
  })
}
export const share = (part, total) => `${total ? Math.round((part / total) * 100) : 0}%`
