import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/auth-state'
import { EventDetailPage } from './catalog/EventCatalogPage'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const login = () => json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 1800 })
const event = (overrides: Record<string, unknown> = {}) => ({
  id: 17, eventCode: 'JAZZ-2027', name: 'Jazz Nights', venue: 'City Hall', category: 'Music',
  startsAt: '2027-03-01T18:30:00Z', ticketPrice: 1499.00, currency: 'INR',
  totalCapacity: 100, availableSeats: 12, coverImageUrl: null,
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', ...overrides,
})
const page = (content: unknown[]) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: content.length ? 1 : 0,
  hasNext: false, hasPrevious: false,
})
const booking = (overrides: Record<string, unknown> = {}) => ({
  id: 501, userId: 42, eventId: 17, tickets: 2, unitPrice: 1499.00,
  totalPrice: 2998.00, currency: 'INR', status: 'CONFIRMED',
  bookedAt: '2026-12-11T12:00:00Z', cancelledAt: null, ...overrides,
})
const problem = (status: number, detail: string) => json(status, {
  type: 'about:blank', title: status === 409 ? 'Conflict' : 'Request failed',
  status, detail, instance: '/api/events/17/book',
})
const urlOf = (call: unknown[]) => new URL(call[0] as string, 'http://localhost')
const bookingCalls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.filter(
  call => urlOf(call).pathname === '/api/events/17/book',
)

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => vi.unstubAllGlobals())

async function signIn(fetchMock: ReturnType<typeof vi.fn>) {
  const user = userEvent.setup()
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('navigation', { name: 'Main navigation' })
  return user
}

async function openDetails(fetchMock: ReturnType<typeof vi.fn>) {
  const user = await signIn(fetchMock)
  window.history.pushState({}, '', '/events/17')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await screen.findByRole('heading', { name: 'Jazz Nights' })
  return user
}

async function openReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /book tickets/i }))
  return screen.findByRole('dialog', { name: /review booking/i })
}

async function submitReview(user: ReturnType<typeof userEvent.setup>, quantity = '2') {
  const dialog = await openReview(user)
  fireEvent.change(within(dialog).getByRole('spinbutton', { name: /ticket quantity/i }), {
    target: { value: quantity },
  })
  await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }))
  return dialog
}

describe('booking eligibility and review', () => {
  test('uses singular seat wording for one remaining seat on catalog cards', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event({ availableSeats: 1 })])))
    const user = await signIn(fetchMock)
    await user.click(screen.getByRole('link', { name: 'Discover' }))
    expect(await screen.findByText('1 seat available')).toBeInTheDocument()
  })

  test('uses singular seat wording for one remaining seat on event details', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event({ availableSeats: 1 })))
    await openDetails(fetchMock)
    expect(screen.getByText('1 seat available')).toBeInTheDocument()
  })

  test('uses singular ticket wording in a one-ticket booking confirmation', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockResolvedValueOnce(json(201, booking({ tickets: 1, totalPrice: 1499 })))
      .mockResolvedValue(json(200, event({ availableSeats: 11 })))
    const user = await openDetails(fetchMock)
    const dialog = await openReview(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }))
    expect(await screen.findByText(/Reference #501 · 1 ticket ·/)).toBeInTheDocument()
  })

  test('keeps keyboard focus inside the review dialog in both directions and starts on quantity', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
    const user = await openDetails(fetchMock)
    const dialog = await openReview(user)
    const quantity = within(dialog).getByRole('spinbutton', { name: /ticket quantity/i })
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    const confirm = within(dialog).getByRole('button', { name: 'Confirm booking' })
    expect(quantity).toHaveFocus()
    await user.tab()
    expect(cancel).toHaveFocus()
    await user.tab()
    expect(confirm).toHaveFocus()
    await user.tab()
    expect(quantity).toHaveFocus()
    await user.tab({ shift: true })
    expect(confirm).toHaveFocus()
    await user.tab({ shift: true })
    expect(cancel).toHaveFocus()
    await user.tab({ shift: true })
    expect(quantity).toHaveFocus()
  })

  test('keeps focus inside the review dialog after a backdrop click so background controls stay unreachable', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
    const user = await openDetails(fetchMock)
    const trigger = screen.getByRole('button', { name: 'Book tickets' })
    const dialog = await openReview(user)
    await user.click(dialog.parentElement!)
    expect(dialog.contains(document.activeElement)).toBe(true)
    for (const shift of [true, true, true, false, false, false]) {
      await user.tab({ shift })
      expect(dialog.contains(document.activeElement)).toBe(true)
    }
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  })

  test('keeps keyboard focus inside the dialog when quantity is locked after an ambiguous failure', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockRejectedValueOnce(new TypeError('offline'))
    const user = await openDetails(fetchMock)
    const dialog = await submitReview(user)
    const retry = await within(dialog).findByRole('button', { name: /retry booking/i })
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    expect(within(dialog).getByRole('spinbutton', { name: /ticket quantity/i })).toBeDisabled()
    expect(dialog).toHaveFocus()
    await user.tab({ shift: true }); expect(retry).toHaveFocus()
    await user.tab({ shift: true }); expect(cancel).toHaveFocus()
    await user.tab({ shift: true }); expect(retry).toHaveFocus()
    await user.tab(); expect(cancel).toHaveFocus()
    await user.tab(); expect(retry).toHaveFocus()
  })

  test('returns focus to the detail booking button after Cancel or Escape', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
    const user = await openDetails(fetchMock)
    const trigger = screen.getByRole('button', { name: 'Book tickets' })
    let dialog = await openReview(user)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    dialog = await openReview(user)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  test('returns focus to the catalog card booking button after dismissal', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    const user = await signIn(fetchMock)
    await user.click(screen.getByRole('link', { name: 'Discover' }))
    const trigger = await screen.findByRole('button', { name: 'Book tickets for Jazz Nights' })
    await user.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: 'Review booking' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(trigger).toHaveFocus()
  })

  test('keeps focus in the dialog while booking controls are disabled during submission', async () => {
    let resolveBooking!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveBooking = resolve }))
      .mockResolvedValue(json(200, event({ availableSeats: 10 })))
    const user = await openDetails(fetchMock)
    const dialog = await submitReview(user)
    await user.tab()
    expect(dialog.contains(document.activeElement)).toBe(true)
    resolveBooking(json(201, booking()))
    expect(await screen.findByText(/booking confirmed/i)).toBeInTheDocument()
  })

  test('enables eligible upcoming catalog cards while sold-out and started cards stay disabled', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([
      event(), event({ id: 18, name: 'Sold Out Show', availableSeats: 0 }),
      event({ id: 19, name: 'Started Show', startsAt: '2020-01-01T00:00:00Z' }),
    ])))
    const user = await signIn(fetchMock)
    await user.click(screen.getByRole('link', { name: 'Discover' }))
    await screen.findByText('Jazz Nights')
    expect(screen.getByRole('button', { name: 'Book tickets for Jazz Nights' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Book tickets for Sold Out Show' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Book tickets for Started Show' })).toBeDisabled()
  })

  test('offers quantity one through available seats and calculates an indicative INR total', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
    const user = await openDetails(fetchMock)
    const dialog = await openReview(user)
    const quantity = within(dialog).getByRole('spinbutton', { name: /ticket quantity/i })
    expect(quantity).toHaveAttribute('min', '1')
    expect(quantity).toHaveAttribute('max', '12')
    expect(quantity).toHaveValue(1)
    fireEvent.change(quantity, { target: { value: '3' } })
    expect(within(dialog).getByText(/₹\s?4,497/)).toBeInTheDocument()
    expect(bookingCalls(fetchMock)).toHaveLength(0)
  })

  test('rejects zero, negative, fractional and excessive quantities before making a booking request', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
    const user = await openDetails(fetchMock)
    const dialog = await openReview(user)
    for (const value of ['0', '-1', '1.5', '13']) {
      fireEvent.change(within(dialog).getByRole('spinbutton', { name: /ticket quantity/i }), {
        target: { value },
      })
      await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }))
      expect(within(dialog).getByRole('alert')).toHaveTextContent(/whole number|available seats|between 1 and 12/i)
      expect(bookingCalls(fetchMock)).toHaveLength(0)
    }
  })

  test('requires an explicit review and confirmation before submission', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
    const user = await openDetails(fetchMock)
    const dialog = await openReview(user)
    expect(within(dialog).getByText('Jazz Nights')).toBeInTheDocument()
    expect(within(dialog).getByText(/₹\s?1,499/)).toBeInTheDocument()
    expect(bookingCalls(fetchMock)).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }))
    expect(screen.queryByRole('dialog', { name: /review booking/i })).not.toBeInTheDocument()
    expect(bookingCalls(fetchMock)).toHaveLength(0)
  })
})

describe('booking submission and idempotency', () => {
  test('sends the authenticated event booking request with tickets and a bounded idempotency key', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockResolvedValueOnce(json(201, booking())).mockResolvedValue(json(200, event({ availableSeats: 10 })))
    const user = await openDetails(fetchMock)
    await submitReview(user)
    await screen.findByText(/booking confirmed/i)
    const calls = bookingCalls(fetchMock)
    expect(calls).toHaveLength(1)
    const [url, options] = calls[0] as [string, RequestInit]
    expect(urlOf([url]).pathname).toBe('/api/events/17/book')
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body as string)).toEqual({ tickets: 2 })
    expect((options.headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
    const key = (options.headers as Headers).get('Idempotency-Key')
    expect(key).toBeTruthy()
    expect(key!.length).toBeLessThanOrEqual(128)
  })

  test('prevents duplicate submissions while the booking request is pending', async () => {
    let resolveBooking!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveBooking = resolve }))
      .mockResolvedValue(json(200, event({ availableSeats: 10 })))
    const user = await openDetails(fetchMock)
    const dialog = await submitReview(user)
    expect(within(dialog).getByRole('button', { name: /confirming|booking/i })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: /confirming|booking/i }))
    expect(bookingCalls(fetchMock)).toHaveLength(1)
    resolveBooking(json(201, booking()))
    expect(await screen.findByText(/booking confirmed/i)).toBeInTheDocument()
  })

  test('retries an ambiguous network failure with the same key and request fingerprint', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockRejectedValueOnce(new TypeError('connection closed after send'))
      .mockResolvedValueOnce(json(201, booking()))
      .mockResolvedValue(json(200, event({ availableSeats: 10 })))
    const user = await openDetails(fetchMock)
    await submitReview(user)
    expect(await screen.findByText('Unable to reach the server. Please try again.')).toBeInTheDocument()
    expect(screen.queryByText(/booking confirmed/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /retry booking/i }))
    expect(await screen.findByText(/booking confirmed/i)).toBeInTheDocument()
    const calls = bookingCalls(fetchMock)
    expect(calls).toHaveLength(2)
    expect((calls[1][1] as RequestInit).body).toBe((calls[0][1] as RequestInit).body)
    expect(((calls[1][1] as RequestInit).headers as Headers).get('Idempotency-Key'))
      .toBe(((calls[0][1] as RequestInit).headers as Headers).get('Idempotency-Key'))
  })

  test('uses a new idempotency key for a genuinely new booking intent', async () => {
    let bookingNumber = 0
    const fetchMock = vi.fn((input: string) => {
      const path = new URL(input, 'http://localhost').pathname
      if (path === '/api/auth/login') return Promise.resolve(login())
      if (path === '/api/events/17/book') {
        bookingNumber += 1
        return Promise.resolve(json(201, booking({ id: 500 + bookingNumber })))
      }
      return Promise.resolve(json(200, event({ availableSeats: 12 - bookingNumber * 2 })))
    })
    const user = await openDetails(fetchMock)
    await submitReview(user)
    await screen.findByText(/booking confirmed/i)
    await submitReview(user)
    await waitFor(() => expect(bookingCalls(fetchMock)).toHaveLength(2))
    const calls = bookingCalls(fetchMock)
    expect(((calls[0][1] as RequestInit).headers as Headers).get('Idempotency-Key')).not.toBe(
      ((calls[1][1] as RequestInit).headers as Headers).get('Idempotency-Key'))
  })

  test('confirms from the server booking snapshot without claiming email delivery', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockResolvedValueOnce(json(201, booking({ unitPrice: 1399, totalPrice: 2798 })))
      .mockResolvedValue(json(200, event({ availableSeats: 10 })))
    const user = await openDetails(fetchMock)
    await submitReview(user)
    expect(await screen.findByText(/booking confirmed/i)).toBeInTheDocument()
    expect(screen.getByText(/#501/)).toBeInTheDocument()
    expect(screen.getByText(/2 tickets/i)).toBeInTheDocument()
    expect(screen.getByText(/₹\s?2,798/)).toBeInTheDocument()
    expect(screen.queryByText(/email sent|email delivered/i)).not.toBeInTheDocument()
  })

  test('refreshes event details and invalidates catalog, search and booking history caches after success', async () => {
    function SignedInDetails() {
      const auth = useAuth()
      return auth.identity ? <MemoryRouter initialEntries={['/events/17']}><Routes>
        <Route path="/events/:id" element={<EventDetailPage />} />
      </Routes></MemoryRouter> : <button onClick={() => void auth.login('member@example.com', 'correctPassword')}>Test sign in</button>
    }
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let booked = false
    const fetchMock = vi.fn((input: string) => {
      const path = new URL(input, 'http://localhost').pathname
      if (path === '/api/auth/login') return Promise.resolve(login())
      if (path === '/api/events/17/book') { booked = true; return Promise.resolve(json(201, booking())) }
      return Promise.resolve(json(200, event({ availableSeats: booked ? 10 : 12 })))
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<QueryClientProvider client={cache}><AuthProvider><SignedInDetails /></AuthProvider></QueryClientProvider>)
    await user.click(screen.getByRole('button', { name: 'Test sign in' }))
    await screen.findByRole('heading', { name: 'Jazz Nights' })
    const listKey = ['events', 'list', null, 0, 'startsAt:asc']
    const searchKey = ['events', 'search', { name: 'Jazz' }, 0, 'startsAt:asc']
    const historyKey = ['bookings', 'me']
    cache.setQueryData(listKey, page([event()]))
    cache.setQueryData(searchKey, page([event()]))
    cache.setQueryData(historyKey, [])
    await submitReview(user)
    expect(await screen.findByText(/booking confirmed/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/10 seats available/i)).toBeInTheDocument())
    expect(cache.getQueryState(listKey)?.isInvalidated).toBe(true)
    expect(cache.getQueryState(searchKey)?.isInvalidated).toBe(true)
    expect(cache.getQueryState(historyKey)?.isInvalidated).toBe(true)
    expect(fetchMock.mock.calls.filter(call => urlOf(call).pathname === '/api/events/17')).toHaveLength(2)
  })
})

describe('booking failures', () => {
  test.each([
    ['insufficient seats', 'Not enough seats available'],
    ['event started', 'Event has started'],
    ['idempotency conflict', 'Idempotency-Key was already used for a different booking request'],
  ])('shows %s conflict without changing the displayed inventory', async (_case, detail) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockResolvedValueOnce(problem(409, detail))
    const user = await openDetails(fetchMock)
    await submitReview(user)
    expect(await screen.findByText(detail)).toBeInTheDocument()
    expect(screen.getByText(/12 seats available/i)).toBeInTheDocument()
    expect(screen.queryByText(/booking confirmed/i)).not.toBeInTheDocument()
    expect(bookingCalls(fetchMock)).toHaveLength(1)
  })

  test.each([
    [400, 'tickets must be a positive integer'],
    [404, 'Event not found'],
  ])('shows %i ProblemDetail without a false confirmation or inventory change', async (status, detail) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockResolvedValueOnce(problem(status, detail))
    const user = await openDetails(fetchMock)
    await submitReview(user)
    expect(await screen.findByText(detail)).toBeInTheDocument()
    expect(screen.getByText(/12 seats available/i)).toBeInTheDocument()
    expect(screen.queryByText(/booking confirmed/i)).not.toBeInTheDocument()
  })

  test('handles unauthorized booking by expiring the session without showing success', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockResolvedValueOnce(problem(401, 'Authentication required'))
    const user = await openDetails(fetchMock)
    await submitReview(user)
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByText(/session expired/i)).toBeInTheDocument()
    expect(screen.queryByText(/booking confirmed/i)).not.toBeInTheDocument()
  })

  test('keeps inventory unchanged after a network failure and offers a safe keyed retry', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, event()))
      .mockRejectedValueOnce(new TypeError('offline'))
    const user = await openDetails(fetchMock)
    await submitReview(user)
    expect(await screen.findByText('Unable to reach the server. Please try again.')).toBeInTheDocument()
    expect(screen.getByText(/12 seats available/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /retry booking/i })).toBeInTheDocument()
    expect(screen.queryByText(/booking confirmed/i)).not.toBeInTheDocument()
  })
})
