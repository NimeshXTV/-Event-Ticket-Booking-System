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
