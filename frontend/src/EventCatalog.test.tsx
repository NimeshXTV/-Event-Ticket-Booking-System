import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const event = (overrides: Record<string, unknown> = {}) => ({
  id: 17, eventCode: 'JAZZ-2027', name: 'Jazz Nights', venue: 'City Hall', category: 'Music',
  startsAt: '2027-01-15T18:30:00Z', ticketPrice: 1499.00, currency: 'INR',
  totalCapacity: 100, availableSeats: 12, coverImageUrl: 'https://images.example.test/jazz.jpg',
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', ...overrides,
})
const page = (content: unknown[], overrides: Record<string, unknown> = {}) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: content.length ? 1 : 0,
  hasNext: false, hasPrevious: false, ...overrides,
})

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => vi.unstubAllGlobals())

async function openCatalog(fetchMock: ReturnType<typeof vi.fn>) {
  const user = userEvent.setup()
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await user.click(await screen.findByRole('link', { name: 'Discover' }))
  return user
}

describe('upcoming event catalog', () => {
  test('fetches the first page through the authenticated event list endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, {
      accessToken: token, tokenType: 'Bearer', expiresIn: 1800,
    })).mockResolvedValueOnce(json(200, page([event()])))
    await openCatalog(fetchMock)
    await screen.findByText('Jazz Nights')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [url, options] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(new URL(url, 'http://localhost').pathname).toBe('/api/events')
    expect((options.headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
  })

  test('renders event details, INR price, cover image and an image fallback', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, {
      accessToken: token, tokenType: 'Bearer', expiresIn: 1800,
    })).mockResolvedValueOnce(json(200, page([
      event(), event({ id: 18, eventCode: 'ART-2027', name: 'Art Fair', coverImageUrl: null }),
    ])))
    await openCatalog(fetchMock)
    expect(await screen.findByText('Jazz Nights')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Jazz Nights' })).toHaveAttribute('src', 'https://images.example.test/jazz.jpg')
    expect(screen.getByText('Art Fair')).toBeInTheDocument()
    const artFair = screen.getByText('Art Fair').closest('article') as HTMLElement
    expect(artFair.querySelector('.event-cover img')).toHaveAttribute('src', expect.stringMatching(/covers\/music\.webp$/))
    expect(screen.queryByText('No image available')).not.toBeInTheDocument()
    expect(screen.getAllByText('City Hall')).toHaveLength(2)
    expect(screen.getAllByText('Music', { selector: '.event-category' })).toHaveLength(2)
    expect(screen.getAllByText(/₹\s?1,499/)).toHaveLength(2)
    expect(screen.getAllByText('16 Jan 2027, 12:00 AM IST')).toHaveLength(2)
    const times = document.querySelectorAll('time[datetime="2027-01-15T18:30:00Z"]')
    expect(times).toHaveLength(2)
    expect(times[0]).toHaveTextContent(/\d{1,2}:\d{2}/)
    expect(screen.getAllByText(/12 seats available/i)).toHaveLength(2)
  })

  test('keeps sold-out events visible but disables their booking action', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, {
      accessToken: token, tokenType: 'Bearer', expiresIn: 1800,
    })).mockResolvedValueOnce(json(200, page([event({ availableSeats: 0 })])))
    await openCatalog(fetchMock)
    expect(await screen.findByText('Jazz Nights')).toBeInTheDocument()
    expect(screen.getByText(/sold out/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /book/i })).toBeDisabled()
  })

  test('does not offer booking when an event has already started', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, {
      accessToken: token, tokenType: 'Bearer', expiresIn: 1800,
    })).mockResolvedValueOnce(json(200, page([event({ startsAt: '2020-01-01T00:00:00Z' })])))
    await openCatalog(fetchMock)
    expect(await screen.findByText('Jazz Nights')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /book/i })).toBeDisabled()
  })

  test('shows loading, empty, and recoverable error states', async () => {
    let resolveCatalog!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, {
      accessToken: token, tokenType: 'Bearer', expiresIn: 1800,
    })).mockImplementationOnce(() => new Promise<Response>(resolve => { resolveCatalog = resolve }))
      .mockResolvedValueOnce(json(200, page([])))
    const user = await openCatalog(fetchMock)
    expect(screen.getByText(/loading events/i)).toBeInTheDocument()
    resolveCatalog(json(503, { status: 503, title: 'Service Unavailable', detail: 'Catalog temporarily unavailable' }))
    expect(await screen.findByText('Catalog temporarily unavailable')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /retry/i }))
    expect(await screen.findByText(/no upcoming events/i)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  test('uses server pagination metadata and requests the selected page', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, {
      accessToken: token, tokenType: 'Bearer', expiresIn: 1800,
    })).mockResolvedValueOnce(json(200, page([event()], {
      totalElements: 21, totalPages: 2, hasNext: true,
    }))).mockResolvedValueOnce(json(200, page([event({ id: 19, name: 'Second Page' })], {
      page: 1, totalElements: 21, totalPages: 2, hasPrevious: true,
    })))
    const user = await openCatalog(fetchMock)
    expect(await screen.findByText('Jazz Nights')).toBeInTheDocument()
    expect(screen.getByText(/page 1 of 2/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /next/i }))
    expect(await screen.findByText('Second Page')).toBeInTheDocument()
    const url = new URL(fetchMock.mock.calls[2][0] as string, 'http://localhost')
    expect(url.pathname).toBe('/api/events')
    expect(url.searchParams.get('page')).toBe('1')
    expect(screen.getByText(/page 2 of 2/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
  })

  test('offers supported server sorting options and sends sortBy and direction', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, {
      accessToken: token, tokenType: 'Bearer', expiresIn: 1800,
    })).mockResolvedValue(json(200, page([event()])))
    const user = await openCatalog(fetchMock)
    await screen.findByText('Jazz Nights')
    const sort = screen.getByRole('combobox', { name: /sort events/i })
    expect(sort).toHaveTextContent('Date')
    expect(sort).toHaveTextContent('Price')
    expect(sort).toHaveTextContent('Name')
    await user.selectOptions(sort, 'ticketPrice:desc')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    const url = new URL(fetchMock.mock.calls[2][0] as string, 'http://localhost')
    expect(url.pathname).toBe('/api/events')
    expect(url.searchParams.get('sortBy')).toBe('ticketPrice')
    expect(url.searchParams.get('direction')).toBe('desc')
    await user.selectOptions(sort, 'name:asc')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    const nameUrl = new URL(fetchMock.mock.calls[3][0] as string, 'http://localhost')
    expect(nameUrl.searchParams.get('sortBy')).toBe('name')
    expect(nameUrl.searchParams.get('direction')).toBe('asc')
  })
})
