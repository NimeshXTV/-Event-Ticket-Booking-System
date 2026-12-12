import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const login = () => json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 1800 })
const event = (overrides: Record<string, unknown> = {}) => ({
  id: 17, eventCode: 'JAZZ-2027', name: 'Jazz Nights', venue: 'City Hall', category: 'Music',
  startsAt: '2027-03-01T18:30:00Z', ticketPrice: 1499.00, currency: 'INR',
  totalCapacity: 100, availableSeats: 12, coverImageUrl: 'https://images.example.test/jazz.jpg',
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', ...overrides,
})
const page = (content: unknown[], overrides: Record<string, unknown> = {}) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: content.length ? 1 : 0,
  hasNext: false, hasPrevious: false, ...overrides,
})
const requestUrl = (call: unknown[]) => new URL(call[0] as string, 'http://localhost')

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

async function openCatalog(fetchMock: ReturnType<typeof vi.fn>) {
  const user = await signIn(fetchMock)
  await user.click(screen.getByRole('link', { name: 'Discover' }))
  await screen.findByText('Jazz Nights')
  return user
}

async function openDetails(fetchMock: ReturnType<typeof vi.fn>) {
  await signIn(fetchMock)
  window.history.pushState({}, '', '/events/17')
  window.dispatchEvent(new PopStateEvent('popstate'))
}

describe('event search', () => {
  test('searches by name through the authenticated search endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event({ name: 'Jazz Encore' })])))
    const user = await openCatalog(fetchMock)
    await user.type(screen.getByRole('textbox', { name: /search by name/i }), 'jazz')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    expect(await screen.findByText('Jazz Encore')).toBeInTheDocument()
    const [url, options] = fetchMock.mock.calls[2] as [string, RequestInit]
    expect(requestUrl([url]).pathname).toBe('/api/events/search')
    expect(requestUrl([url]).searchParams.get('name')).toBe('jazz')
    expect((options.headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
  })

  test('combines every supported filter using the backend query names', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event()])))
    const user = await openCatalog(fetchMock)
    await user.type(screen.getByRole('textbox', { name: /search by name/i }), 'Jazz')
    await user.type(screen.getByRole('textbox', { name: /^venue$/i }), 'City Hall')
    await user.selectOptions(screen.getByRole('combobox', { name: /^category$/i }), 'Music')
    fireEvent.change(screen.getByLabelText(/from date/i), { target: { value: '2027-03-01' } })
    fireEvent.change(screen.getByLabelText(/to date/i), { target: { value: '2027-03-31' } })
    fireEvent.change(screen.getByLabelText(/minimum price/i), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText(/maximum price/i), { target: { value: '2000' } })
    await user.click(screen.getByRole('button', { name: /search events/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    const url = requestUrl(fetchMock.mock.calls[2])
    expect(url.pathname).toBe('/api/events/search')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      name: 'Jazz', venue: 'City Hall', category: 'Music', dateFrom: '2027-03-01',
      dateTo: '2027-03-31', priceMin: '1000', priceMax: '2000',
    })
  })

  test('filters by the same predefined categories offered to administrators', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event({ id: 19, name: 'Street Food Fair', category: 'Food & Drink' })])))
    const user = await openCatalog(fetchMock)
    const category = screen.getByRole('combobox', { name: /^category$/i })
    expect(category).toHaveValue('')
    expect(Array.from(category.querySelectorAll('option'), option => option.textContent)).toEqual([
      'All categories', 'Music', 'Technology', 'Sports', 'Comedy', 'Arts & Culture', 'Business',
      'Education', 'Food & Drink', 'Gaming', 'Other', 'Custom category…'])
    expect(screen.queryByRole('textbox', { name: /^custom category$/i })).not.toBeInTheDocument()
    await user.selectOptions(category, 'Food & Drink')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    expect(await screen.findByText('Street Food Fair')).toBeInTheDocument()
    expect(requestUrl(fetchMock.mock.calls[2]).searchParams.get('category')).toBe('Food & Drink')
  })

  test('still discovers events whose category is outside the predefined list', async () => {
    const legacy = event({ id: 20, name: 'Winter Showcase', category: 'Showcase' })
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event(), legacy])))
      .mockResolvedValueOnce(json(200, page([legacy])))
    const user = await openCatalog(fetchMock)
    expect(screen.getByText('Showcase')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /^category$/i })).toHaveValue('')
    await user.type(screen.getByRole('textbox', { name: /search by name/i }), 'showcase')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    const url = requestUrl(fetchMock.mock.calls[2])
    expect(url.searchParams.get('name')).toBe('showcase')
    expect(url.searchParams.has('category')).toBe(false)
    expect(await screen.findByText('Winter Showcase')).toBeInTheDocument()
  })

  test('filters by a typed custom category combined with other filters and the selected sort', async () => {
    const legacy = event({ id: 20, name: 'Winter Showcase', category: 'Showcase' })
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event(), legacy])))
      .mockResolvedValueOnce(json(200, page([legacy, event()])))
      .mockResolvedValueOnce(json(200, page([legacy])))
    const user = await openCatalog(fetchMock)
    await user.selectOptions(screen.getByRole('combobox', { name: /sort events/i }), 'ticketPrice:desc')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    await user.selectOptions(screen.getByRole('combobox', { name: /^category$/i }), 'Custom category…')
    await user.type(screen.getByRole('textbox', { name: /^custom category$/i }), '  Showcase ')
    await user.type(screen.getByRole('textbox', { name: /search by name/i }), 'winter')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    const url = requestUrl(fetchMock.mock.calls[3])
    expect(url.pathname).toBe('/api/events/search')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: '0', size: '20', sortBy: 'ticketPrice', direction: 'desc', name: 'winter', category: 'Showcase',
    })
    expect(await screen.findByText('Winter Showcase')).toBeInTheDocument()
  })

  test('requires a value for a custom category before searching', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    const user = await openCatalog(fetchMock)
    await user.selectOptions(screen.getByRole('combobox', { name: /^category$/i }), 'Custom category…')
    await user.type(screen.getByRole('textbox', { name: /^custom category$/i }), '   ')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a custom category to search for.')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('drops the custom category when another option is chosen or filters are cleared', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event()])))
    const user = await openCatalog(fetchMock)
    const category = screen.getByRole('combobox', { name: /^category$/i })
    await user.selectOptions(category, 'Custom category…')
    await user.type(screen.getByRole('textbox', { name: /^custom category$/i }), 'Showcase')
    await user.selectOptions(category, 'Music')
    expect(screen.queryByRole('textbox', { name: /^custom category$/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /search events/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(requestUrl(fetchMock.mock.calls[2]).searchParams.get('category')).toBe('Music')
    await user.selectOptions(category, 'Custom category…')
    expect(screen.getByRole('textbox', { name: /^custom category$/i })).toHaveValue('')
    await user.type(screen.getByRole('textbox', { name: /^custom category$/i }), 'Showcase')
    await user.click(screen.getByRole('button', { name: /clear filters/i }))
    expect(category).toHaveValue('')
    expect(screen.queryByRole('textbox', { name: /^custom category$/i })).not.toBeInTheDocument()
  })

  test('asks for IST calendar days when filtering by date, without shifting the chosen dates', async () => {
    const boundary = event({ id: 18, name: 'Late Show', startsAt: '2027-03-01T18:29:59Z' })
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([boundary])))
    const user = await openCatalog(fetchMock)
    fireEvent.change(screen.getByLabelText(/from date/i), { target: { value: '2027-03-01' } })
    fireEvent.change(screen.getByLabelText(/to date/i), { target: { value: '2027-03-01' } })
    await user.click(screen.getByRole('button', { name: /search events/i }))
    expect(await screen.findByText('Late Show')).toBeInTheDocument()
    const url = requestUrl(fetchMock.mock.calls[2])
    expect(url.searchParams.get('dateFrom')).toBe('2027-03-01')
    expect(url.searchParams.get('dateTo')).toBe('2027-03-01')
    expect(url.searchParams.get('timeZone')).toBe('Asia/Kolkata')
    expect(screen.getByLabelText('From date (IST)')).toBeInTheDocument()
    expect(screen.getByLabelText('To date (IST)')).toBeInTheDocument()
    expect(document.querySelector('time[datetime="2027-03-01T18:29:59Z"]')).toHaveTextContent('1 Mar 2027, 11:59 PM IST')
  })

  test('asks for IST days with a single-sided date filter and not when no date is chosen', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event()])))
    const user = await openCatalog(fetchMock)
    fireEvent.change(screen.getByLabelText(/to date/i), { target: { value: '2027-03-31' } })
    await user.click(screen.getByRole('button', { name: /search events/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    const dated = requestUrl(fetchMock.mock.calls[2])
    expect(dated.searchParams.get('dateTo')).toBe('2027-03-31')
    expect(dated.searchParams.has('dateFrom')).toBe(false)
    expect(dated.searchParams.get('timeZone')).toBe('Asia/Kolkata')
    fireEvent.change(screen.getByLabelText(/to date/i), { target: { value: '' } })
    await user.type(screen.getByRole('textbox', { name: /search by name/i }), 'jazz')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    expect(requestUrl(fetchMock.mock.calls[3]).searchParams.has('timeZone')).toBe(false)
  })

  test('validates reversed date and price ranges without sending invalid requests', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
    const user = await openCatalog(fetchMock)
    fireEvent.change(screen.getByLabelText(/from date/i), { target: { value: '2027-04-02' } })
    fireEvent.change(screen.getByLabelText(/to date/i), { target: { value: '2027-04-01' } })
    await user.click(screen.getByRole('button', { name: /search events/i }))
    expect(screen.getByText(/start date must be on or before end date/i)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    fireEvent.change(screen.getByLabelText(/to date/i), { target: { value: '2027-04-03' } })
    fireEvent.change(screen.getByLabelText(/minimum price/i), { target: { value: '2000' } })
    fireEvent.change(screen.getByLabelText(/maximum price/i), { target: { value: '1000' } })
    await user.click(screen.getByRole('button', { name: /search events/i }))
    expect(screen.getByText(/minimum price must not exceed maximum price/i)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('resets search pagination to page zero while retaining the selected sort', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()], { totalElements: 21, totalPages: 2, hasNext: true })))
      .mockResolvedValueOnce(json(200, page([event({ name: 'Page Two' })], {
        page: 1, totalElements: 21, totalPages: 2, hasPrevious: true,
      }))).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event({ name: 'Search Result' })])))
    const user = await openCatalog(fetchMock)
    await user.click(screen.getByRole('button', { name: /next/i }))
    await screen.findByText('Page Two')
    await user.selectOptions(screen.getByRole('combobox', { name: /sort events/i }), 'ticketPrice:desc')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    await user.type(screen.getByRole('textbox', { name: /search by name/i }), 'Search')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    expect(await screen.findByText('Search Result')).toBeInTheDocument()
    const url = requestUrl(fetchMock.mock.calls[4])
    expect(url.pathname).toBe('/api/events/search')
    expect(url.searchParams.get('page')).toBe('0')
    expect(url.searchParams.get('sortBy')).toBe('ticketPrice')
    expect(url.searchParams.get('direction')).toBe('desc')
  })

  test('clears filters and returns to the unfiltered upcoming catalog', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, page([event({ name: 'Filtered Jazz' })])))
      .mockResolvedValueOnce(json(200, page([event()])))
    const user = await openCatalog(fetchMock)
    await user.type(screen.getByRole('textbox', { name: /search by name/i }), 'Filtered')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    await screen.findByText('Filtered Jazz')
    await user.click(screen.getByRole('button', { name: /clear filters/i }))
    expect(await screen.findByText('Jazz Nights')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /search by name/i })).toHaveValue('')
    expect(fetchMock.mock.calls.filter(call => requestUrl(call).pathname === '/api/events/search')).toHaveLength(1)
  })

  test('shows search loading, empty, error and retry states', async () => {
    let resolveSearch!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveSearch = resolve }))
      .mockResolvedValueOnce(json(200, page([])))
    const user = await openCatalog(fetchMock)
    await user.type(screen.getByRole('textbox', { name: /search by name/i }), 'missing')
    await user.click(screen.getByRole('button', { name: /search events/i }))
    expect(screen.getByText(/loading events|searching events/i)).toBeInTheDocument()
    resolveSearch(json(503, { status: 503, title: 'Service Unavailable', detail: 'Search temporarily unavailable' }))
    expect(await screen.findByText('Search temporarily unavailable')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /retry/i }))
    expect(await screen.findByText(/no events match/i)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})

describe('event details', () => {
  test('opens details from an event card', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, event()))
    const user = await openCatalog(fetchMock)
    await user.click(screen.getByRole('link', { name: /view details for jazz nights/i }))
    expect(window.location.pathname).toBe('/events/17')
    expect(await screen.findByRole('heading', { name: 'Jazz Nights' })).toBeInTheDocument()
  })

  test('loads event details from the authenticated endpoint and displays the event', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, event()))
    await openDetails(fetchMock)
    expect(await screen.findByRole('heading', { name: 'Jazz Nights' })).toBeInTheDocument()
    const [url, options] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(requestUrl([url]).pathname).toBe('/api/events/17')
    expect((options.headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(screen.getByText('City Hall')).toBeInTheDocument()
    expect(screen.getByText('Music')).toBeInTheDocument()
    expect(screen.getByText(/₹\s?1,499/)).toBeInTheDocument()
    expect(screen.getByText(/12 seats available/i)).toBeInTheDocument()
  })

  test('shows loading, not-found and recoverable error states for details', async () => {
    let resolveDetails!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveDetails = resolve }))
      .mockResolvedValueOnce(json(200, event()))
    const user = userEvent.setup()
    await openDetails(fetchMock)
    expect(await screen.findByText(/loading event details/i)).toBeInTheDocument()
    resolveDetails(json(503, { status: 503, title: 'Service Unavailable', detail: 'Event details unavailable' }))
    expect(await screen.findByText('Event details unavailable')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /retry/i }))
    expect(await screen.findByRole('heading', { name: 'Jazz Nights' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  test('explains a missing or soft-deleted event without exposing a booking action', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(404, { status: 404, title: 'Not Found', detail: 'Event not found' }))
    await openDetails(fetchMock)
    expect(await screen.findByText(/event not found/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /book/i })).not.toBeInTheDocument()
  })

  test.each([
    ['sold-out', { availableSeats: 0 }],
    ['started', { startsAt: '2020-01-01T00:00:00Z' }],
  ])('disables booking on %s event details', async (_case, overrides) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, event(overrides)))
    await openDetails(fetchMock)
    expect(await screen.findByRole('heading', { name: 'Jazz Nights' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /book/i })).toBeDisabled()
  })
})
