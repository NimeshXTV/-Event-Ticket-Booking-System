// EventBook stores and exchanges instants in UTC but presents every date and time in Indian
// Standard Time. The zone is fixed rather than taken from the browser, so all users see the same
// times wherever their device is set.
export const APP_TIME_ZONE = 'Asia/Kolkata'

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric',
  hour: 'numeric', minute: '2-digit', hour12: true,
})

/** Formats an ISO-8601 instant as, for example, "25 Dec 2026, 6:00 PM IST". */
export function formatIst(instant: string) {
  const value = Object.fromEntries(parts.formatToParts(new Date(instant)).map(part => [part.type, part.value]))
  return `${value.day} ${value.month} ${value.year}, ${value.hour}:${value.minute} ${value.dayPeriod} IST`
}

// Asia/Kolkata has used a fixed UTC+05:30 offset, with no daylight saving, since 1945, so
// datetime-local values can be converted with plain arithmetic, independent of the browser zone.
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000

/** Epoch milliseconds for an IST wall time from a datetime-local input ("YYYY-MM-DDTHH:mm"), or NaN. */
export function istInputToEpochMs(local: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local)
  if (!match) return NaN
  const [, year, month, day, hour, minute] = match.map(Number)
  return Date.UTC(year, month - 1, day, hour, minute) - IST_OFFSET_MS
}

/** Converts an IST wall time from a datetime-local input into a UTC ISO-8601 instant. */
export function istInputToInstant(local: string) {
  return new Date(istInputToEpochMs(local)).toISOString().replace('.000Z', 'Z')
}

/** Converts a UTC ISO-8601 instant into the IST wall time a datetime-local input expects. */
export function instantToIstInput(instant: string) {
  return new Date(Date.parse(instant) + IST_OFFSET_MS).toISOString().slice(0, 16)
}
