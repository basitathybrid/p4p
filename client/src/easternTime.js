// P3M transaction times are US Eastern: show them in Eastern time on every device.
export const EASTERN_TIME_ZONE = 'America/New_York'

// The moment a day (YYYY-MM-DD) starts in US Eastern time, as an ISO time. The clocks never
// change at midnight there, so one of the two offsets is right.
export function easternMidnight(day) {
  const hour = new Intl.DateTimeFormat('en-US', { timeZone: EASTERN_TIME_ZONE, hour: 'numeric', hourCycle: 'h23' })
  const start = ['04', '05'].map((offset) => new Date(`${day}T${offset}:00:00Z`)).find((date) => !Number.isNaN(date.getTime()) && Number(hour.format(date)) === 0)
  return start ? start.toISOString() : null
}
