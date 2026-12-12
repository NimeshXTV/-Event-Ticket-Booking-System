import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const login = () => json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 1800 })
const booking = (overrides: Record<string, unknown> = {}) => ({
  id: 501,
  event: { id: 17, eventCode: 'JAZZ-2027', name: 'Jazz Nights', venue: 'City Hall',
    category: 'Music', startsAt: '2027-03-01T18:30:00Z', coverImageUrl: null },
  tickets: 2, unitPrice: 1499.00, totalPrice: 2998.00, currency: 'INR',
  status: 'CONFIRMED', bookedAt: '2026-12-11T12:00:00Z', cancelledAt: null, ...overrides,
})

async function openHistory(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('navigation', { name: 'Main navigation' })
  await user.click(screen.getByRole('link', { name: 'My Bookings' }))
  return user
}

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => vi.unstubAllGlobals())

describe('my booking history', () => {
  test('loads only the authenticated user history using the bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
    await openHistory(fetchMock)
    expect(await screen.findByText('Jazz Nights')).toBeInTheDocument()
    const call = fetchMock.mock.calls.find(args => String(args[0]).endsWith('/api/bookings/me'))
    expect(call).toBeDefined()
    expect((call![1].headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
  })

  test('shows original price, reference, quantity, booking date and status without reordering records', async () => {
    const later = booking({ id: 502, event: { ...booking().event, name: 'Late Show' },
      tickets: 1, unitPrice: 1750, totalPrice: 1750, bookedAt: '2026-12-12T12:00:00Z' })
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [later, booking()]))
    await openHistory(fetchMock)
    const cards = await screen.findAllByRole('article')
    expect(cards).toHaveLength(2)
    expect(within(cards[0]).getByText('Late Show')).toBeInTheDocument()
    expect(within(cards[0]).getByText(/#502/)).toBeInTheDocument()
    expect(within(cards[0]).getByText(/1 ticket/)).toBeInTheDocument()
    expect(within(cards[0]).getByText(/Unit price ₹\s?1,750/)).toBeInTheDocument()
    expect(within(cards[0]).getByText(/confirmed/i)).toBeInTheDocument()
    expect(within(cards[0]).getByText(/12 Dec 2026/)).toBeInTheDocument()
    expect(within(cards[1]).getByText(/#501/)).toBeInTheDocument()
    expect(within(cards[1]).getByText(/₹\s?1,499/)).toBeInTheDocument()
    expect(within(cards[1]).getByText(/₹\s?2,998/)).toBeInTheDocument()
  })

  test('retains cancelled bookings and event details after soft deletion', async () => {
    const cancelled = booking({ status: 'CANCELLED', cancelledAt: '2026-12-12T08:00:00Z',
      event: { ...booking().event, name: 'Past Jazz Night' } })
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [cancelled]))
    await openHistory(fetchMock)
    const card = await screen.findByRole('article')
    expect(within(card).getByText('Past Jazz Night')).toBeInTheDocument()
    expect(within(card).getByText(/City Hall · 2 Mar 2027, 12:00 AM IST/)).toBeInTheDocument()
    expect(within(card).getByText('Cancelled')).toBeInTheDocument()
    expect(within(card).getByText(/₹\s?2,998/)).toBeInTheDocument()
    expect(within(card).getByText(/Cancelled 12 Dec 2026/)).toBeInTheDocument()
  })

  test('shows each event category with its cover image or an image fallback', async () => {
    const withCover = booking({ id: 503, event: { ...booking().event, name: 'Cover Show', category: 'Comedy',
      coverImageUrl: 'https://images.example.com/cover-show.jpg' } })
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [withCover, booking()]))
    await openHistory(fetchMock)
    const [coverCard, fallbackCard] = await screen.findAllByRole('article')
    expect(within(coverCard).getByText('Comedy')).toBeInTheDocument()
    expect(within(coverCard).getByRole('img', { name: 'Cover Show' })).toHaveAttribute('src', 'https://images.example.com/cover-show.jpg')
    expect(within(coverCard).queryByText(/no image available/i)).not.toBeInTheDocument()
    expect(within(fallbackCard).getByText('Music')).toBeInTheDocument()
    expect(fallbackCard.querySelector('.history-cover img')).toHaveAttribute('src', expect.stringMatching(/covers\/music\.webp$/))
    expect(fallbackCard.querySelector('.history-cover img')).toHaveAttribute('alt', '')
    expect(within(fallbackCard).queryByText(/no image available/i)).not.toBeInTheDocument()
  })

  test('shows loading then an empty state when no bookings exist', async () => {
    let resolveHistory!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveHistory = resolve }))
    await openHistory(fetchMock)
    expect(screen.getByRole('status')).toHaveTextContent(/loading bookings/i)
    resolveHistory(json(200, []))
    expect(await screen.findByText(/no bookings yet/i)).toBeInTheDocument()
  })

  test('offers retry after a history error and renders the recovered response', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(503, { title: 'Unavailable', status: 503, detail: 'History is unavailable.' }))
      .mockResolvedValueOnce(json(200, [booking()]))
    const user = await openHistory(fetchMock)
    expect(await screen.findByRole('alert')).toHaveTextContent('History is unavailable.')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByText('Jazz Nights')).toBeInTheDocument())
    expect(fetchMock.mock.calls.filter(args => String(args[0]).endsWith('/api/bookings/me'))).toHaveLength(2)
  })

  test('uses the shared cover selection: category photograph, custom precedence and fallbacks', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [
      booking({ id: 601, event: { ...booking().event, id: 31, name: 'Comedy Default', category: 'Comedy', coverImageUrl: null } }),
      booking({ id: 602, event: { ...booking().event, id: 32, name: 'Broken Own Cover', category: 'Sports',
        coverImageUrl: 'https://images.example.test/missing.jpg' } }),
    ]))
    await openHistory(fetchMock)
    const defaultCard = (await screen.findByText('Comedy Default')).closest('article') as HTMLElement
    const defaultImage = defaultCard.querySelector('.history-cover img')
    expect(defaultImage).toHaveAttribute('src', expect.stringMatching(/covers\/comedy\.webp$/))
    expect(defaultImage).toHaveAttribute('alt', '')
    expect(defaultImage).toHaveAttribute('loading', 'lazy')
    const brokenCard = screen.getByText('Broken Own Cover').closest('article') as HTMLElement
    fireEvent.error(within(brokenCard).getByRole('img', { name: 'Broken Own Cover' }))
    expect(brokenCard.querySelector('.history-cover img')).toHaveAttribute('src', expect.stringMatching(/covers\/sports\.webp$/))
    fireEvent.error(brokenCard.querySelector('.history-cover img') as HTMLElement)
    expect(brokenCard.querySelector('.history-cover img')).toHaveAttribute('src', expect.stringMatching(/covers\/other\.webp$/))
    fireEvent.error(brokenCard.querySelector('.history-cover img') as HTMLElement)
    expect(within(brokenCard).getByText('No image available')).toBeInTheDocument()
    expect(within(brokenCard).getByRole('button', { name: /cancel booking/i })).toBeEnabled()
  })
})
