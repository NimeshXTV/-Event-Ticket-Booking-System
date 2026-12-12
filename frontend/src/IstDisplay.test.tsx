import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const login = () => json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 3600 })
const event = (id: number, name: string, startsAt: string) => ({
  id, eventCode: `EVT-${id}`, name, venue: 'City Hall', category: 'Music', startsAt, ticketPrice: 1499.00,
  currency: 'INR', totalCapacity: 100, availableSeats: 12, coverImageUrl: null,
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
})
const page = (content: unknown[]) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: 1, hasNext: false, hasPrevious: false,
})

// Instant (as the API returns it, in UTC) and the IST text every customer must see for it.
const cases: [string, string, string][] = [
  ['Evening show', '2026-12-25T12:30:00Z', '25 Dec 2026, 6:00 PM IST'],
  ['New Year midnight', '2026-12-31T18:30:00Z', '1 Jan 2027, 12:00 AM IST'],
  ['Leap day late show', '2028-02-28T19:00:00Z', '29 Feb 2028, 12:30 AM IST'],
  ['April opener', '2027-03-31T20:00:00Z', '1 Apr 2027, 1:30 AM IST'],
  ['Morning raga', '2027-06-15T03:05:00Z', '15 Jun 2027, 8:35 AM IST'],
]

async function signIn(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('navigation', { name: 'Main navigation' })
  return user
}

// Each zone with its UTC offset on 1 January 2027, as Date.getTimezoneOffset() reports it.
const browserZones: [string, number][] = [
  ['Asia/Kolkata', -330], ['America/Los_Angeles', 480], ['Pacific/Kiritimati', -840], ['UTC', 0],
]

describe.each(browserZones)(
  'customer timestamps in IST when the browser time zone is %s', (timeZone, offsetMinutes) => {
    beforeAll(() => { vi.stubEnv('TZ', timeZone) })
    afterAll(() => { vi.unstubAllEnvs() })

    test('the browser time zone really is switched for this run', () => {
      expect(new Date(2027, 0, 1).getTimezoneOffset()).toBe(offsetMinutes)
    })

    beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
    afterEach(() => vi.unstubAllGlobals())

    test('event cards show IST, across midnight, month, year and leap-day boundaries', async () => {
      const events = cases.map(([name, startsAt], index) => event(index + 1, name, startsAt))
      const user = await signIn(vi.fn().mockResolvedValueOnce(login()).mockResolvedValue(json(200, page(events))))
      await user.click(screen.getByRole('link', { name: 'Discover' }))
      for (const [name, startsAt, expected] of cases) {
        const card = (await screen.findByText(name)).closest('article') as HTMLElement
        const time = within(card).getByText(expected)
        expect(time.tagName).toBe('TIME')
        expect(time).toHaveAttribute('dateTime', startsAt)
      }
      expect(screen.queryByText(/UTC/)).not.toBeInTheDocument()
    })

    test('event details show the start time in IST', async () => {
      await signIn(vi.fn().mockResolvedValueOnce(login())
        .mockResolvedValue(json(200, event(7, 'Details Night', '2026-12-31T18:30:00Z'))))
      window.history.pushState({}, '', '/events/7')
      window.dispatchEvent(new PopStateEvent('popstate'))
      expect(await screen.findByText('1 Jan 2027, 12:00 AM IST')).toBeInTheDocument()
      expect(screen.queryByText(/UTC/)).not.toBeInTheDocument()
    })

    test('My Bookings shows event, booking and cancellation times in IST', async () => {
      const bookingRow = {
        id: 501, event: { id: 17, eventCode: 'JAZZ-2027', name: 'Jazz Nights', venue: 'City Hall', category: 'Music',
          startsAt: '2027-03-01T18:30:00Z', coverImageUrl: null },
        tickets: 2, unitPrice: 1499.00, totalPrice: 2998.00, currency: 'INR', status: 'CANCELLED',
        bookedAt: '2026-12-11T20:15:00Z', cancelledAt: '2026-12-12T08:00:00Z',
      }
      const user = await signIn(vi.fn().mockResolvedValueOnce(login()).mockResolvedValue(json(200, [bookingRow])))
      await user.click(screen.getByRole('link', { name: 'My Bookings' }))
      expect(await screen.findByText('City Hall · 2 Mar 2027, 12:00 AM IST')).toBeInTheDocument()
      expect(screen.getByText('Booked 12 Dec 2026, 1:45 AM IST')).toBeInTheDocument()
      expect(screen.getByText('Cancelled 12 Dec 2026, 1:30 PM IST')).toBeInTheDocument()
      expect(screen.queryByText(/UTC/)).not.toBeInTheDocument()
    })
  })
