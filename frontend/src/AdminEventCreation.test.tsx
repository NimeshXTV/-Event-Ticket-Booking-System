import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '1', role: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const login = () => json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 1800 })
const event = (overrides: Record<string, unknown> = {}) => ({
  id: 17, eventCode: 'JAZZ-2027', name: 'Jazz Nights', venue: 'City Hall', category: 'Music',
  startsAt: '2027-01-15T18:30:00Z', ticketPrice: 1499.00, currency: 'INR',
  totalCapacity: 100, availableSeats: 12, coverImageUrl: null,
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', ...overrides,
})
const page = (content: unknown[], overrides: Record<string, unknown> = {}) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: content.length ? 1 : 0,
  hasNext: false, hasPrevious: false, ...overrides,
})
const problem = (status: number, detail: string) => json(status, { type: 'about:blank', title: 'Request failed', status, detail })
const callsTo = (fetchMock: ReturnType<typeof vi.fn>, predicate: (url: string, init: RequestInit) => boolean) =>
  fetchMock.mock.calls.filter(([url, init]) => predicate(String(url), (init ?? {}) as RequestInit))
const createCalls = (fetchMock: ReturnType<typeof vi.fn>) =>
  callsTo(fetchMock, (url, init) => url.endsWith('/api/events') && init.method === 'POST')

async function openAdmin(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'admin@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('heading', { name: 'Event management' })
  return user
}

async function fillEventForm(user: ReturnType<typeof userEvent.setup>, values: {
  name: string; venue: string; category: string; startsAt: string; price: string; capacity: string; cover?: string
}) {
  await user.type(screen.getByLabelText('Event name'), values.name)
  await user.type(screen.getByLabelText('Venue'), values.venue)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), values.category)
  fireEvent.change(screen.getByLabelText('Starts at (IST)'), { target: { value: values.startsAt } })
  await user.type(screen.getByLabelText('Ticket price (INR)'), values.price)
  await user.type(screen.getByLabelText('Initial capacity'), values.capacity)
  if (values.cover) {
    await user.click(screen.getByLabelText('Cover image URL (optional)'))
    await user.paste(values.cover)
  }
}

const validEvent = { name: 'Rock Fest', venue: 'Arena', category: 'Music',
  startsAt: '2027-05-01T19:00', price: '2500.50', capacity: '500' }

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('administrative event dashboard', () => {
  test('lists upcoming events through the authenticated catalog endpoint with inventory', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    await openAdmin(fetchMock)
    const row = await screen.findByRole('article', { name: /JAZZ-2027/ })
    expect(within(row).getByText('Jazz Nights')).toBeInTheDocument()
    expect(within(row).getByText(/City Hall/)).toBeInTheDocument()
    expect(within(row).getByText(/16 Jan 2027, 12:00 AM IST/)).toBeInTheDocument()
    expect(within(row).getByText(/₹\s?1,499\.00/)).toBeInTheDocument()
    expect(within(row).getByText('12 of 100 seats available')).toBeInTheDocument()
    const [url, init] = callsTo(fetchMock, url => url.includes('/api/events?'))[0]
    expect(String(url)).toContain('page=0')
    expect(String(url)).toContain('size=20')
    expect(((init as RequestInit).headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
  })

  test('shows loading and then an empty state', async () => {
    let resolveList!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveList = resolve }))
    await openAdmin(fetchMock)
    await waitFor(() => expect(callsTo(fetchMock, url => url.includes('/api/events?'))).toHaveLength(1))
    expect(screen.getByRole('status')).toHaveTextContent(/loading events/i)
    resolveList(json(200, page([])))
    expect(await screen.findByText(/no upcoming events/i)).toBeInTheDocument()
  })

  test('offers retry after a list error and renders the recovered response', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(problem(503, 'Events are unavailable.'))
      .mockResolvedValueOnce(json(200, page([event()])))
    const user = await openAdmin(fetchMock)
    expect(await screen.findByRole('alert')).toHaveTextContent('Events are unavailable.')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('article', { name: /JAZZ-2027/ })).toBeInTheDocument()
  })

  test('pages through events using server pagination metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event()], { totalPages: 2, totalElements: 21, hasNext: true })))
      .mockResolvedValueOnce(json(200, page([event({ id: 18, eventCode: 'OPERA-2027', name: 'Opera Night' })],
        { page: 1, totalPages: 2, totalElements: 21, hasPrevious: true })))
    const user = await openAdmin(fetchMock)
    await screen.findByRole('article', { name: /JAZZ-2027/ })
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByRole('article', { name: /OPERA-2027/ })).toBeInTheDocument()
    expect(String(callsTo(fetchMock, url => url.includes('/api/events?')).at(-1)![0])).toContain('page=1')
  })

  test('returns to the previous page', async () => {
    const first = page([event()], { totalPages: 2, totalElements: 21, hasNext: true })
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, first))
      .mockResolvedValueOnce(json(200, page([event({ id: 18, eventCode: 'OPERA-2027', name: 'Opera Night' })],
        { page: 1, totalPages: 2, totalElements: 21, hasPrevious: true })))
      .mockResolvedValue(json(200, first))
    const user = await openAdmin(fetchMock)
    await screen.findByRole('article', { name: /JAZZ-2027/ })
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    await screen.findByRole('article', { name: /OPERA-2027/ })
    await user.click(screen.getByRole('button', { name: 'Previous page' }))
    expect(await screen.findByRole('article', { name: /JAZZ-2027/ })).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
  })
})

describe('administrative event creation', () => {
  test('opens the form without an event code input, focuses the event name and cancels without a request', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
    const user = await openAdmin(fetchMock)
    const open = screen.getByRole('button', { name: 'New event' })
    await user.click(open)
    const form = screen.getByRole('form', { name: 'New event' })
    expect(within(form).queryByLabelText(/event code/i)).not.toBeInTheDocument()
    expect(within(form).getByText(/event code is generated automatically/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Event name')).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Event name')).not.toBeInTheDocument()
    expect(open).toHaveFocus()
    expect(createCalls(fetchMock)).toHaveLength(0)
  })

  test('requires every mandatory field before sending a request', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
    const user = await openAdmin(fetchMock)
    await user.click(screen.getByRole('button', { name: 'New event' }))
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    for (const message of ['Event name is required.', 'Venue is required.',
      'Category is required.', 'Start time is required.', 'Ticket price is required.', 'Capacity is required.']) {
      expect(screen.getByText(message)).toBeInTheDocument()
    }
    expect(screen.queryByText(/event code is required/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Event name')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Event name')).toHaveAccessibleDescription('Event name is required.')
    expect(createCalls(fetchMock)).toHaveLength(0)
  })

  test('rejects values the backend would reject without sending a request', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
    const user = await openAdmin(fetchMock)
    await user.click(screen.getByRole('button', { name: 'New event' }))
    await fillEventForm(user, { ...validEvent, startsAt: '2020-01-01T10:00',
      price: '12.345', capacity: '2.5', cover: `https://example.com/${'x'.repeat(2040)}` })
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(screen.getByText('Start time must be in the future.')).toBeInTheDocument()
    expect(screen.getByText('Enter a non-negative price with at most two decimal places.')).toBeInTheDocument()
    expect(screen.getByText('Capacity must be a whole number from 1 to 2147483647.')).toBeInTheDocument()
    expect(screen.getByText('Cover image URL must be at most 2048 characters.')).toBeInTheDocument()
    expect(createCalls(fetchMock)).toHaveLength(0)
  })

  test('enforces the remaining backend length, price and capacity limits', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
    const user = await openAdmin(fetchMock)
    await user.click(screen.getByRole('button', { name: 'New event' }))
    await fillEventForm(user, { ...validEvent, price: '12345678901', capacity: '2147483648' })
    for (const [label, value] of [['Event name', 'N'.repeat(201)], ['Venue', 'V'.repeat(201)]]) {
      await user.clear(screen.getByLabelText(label))
      await user.click(screen.getByLabelText(label))
      await user.paste(value)
    }
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(screen.getByText('Event name must be at most 200 characters.')).toBeInTheDocument()
    expect(screen.getByText('Venue must be at most 200 characters.')).toBeInTheDocument()
    expect(screen.getByText('Enter a non-negative price with at most two decimal places.')).toBeInTheDocument()
    expect(screen.getByText('Capacity must be a whole number from 1 to 2147483647.')).toBeInTheDocument()
    expect(createCalls(fetchMock)).toHaveLength(0)
  })

  test('offers exactly the predefined categories and requires a choice', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
    const user = await openAdmin(fetchMock)
    await user.click(screen.getByRole('button', { name: 'New event' }))
    const category = screen.getByRole('combobox', { name: 'Category' })
    expect(category).toHaveValue('')
    expect(within(category).getAllByRole('option').map(option => option.textContent)).toEqual([
      'Select a category', 'Music', 'Technology', 'Sports', 'Comedy', 'Arts & Culture', 'Business',
      'Education', 'Food & Drink', 'Gaming', 'Other'])
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(category).toHaveAccessibleDescription('Category is required.')
    expect(createCalls(fetchMock)).toHaveLength(0)
  })

  test('sends the selected category exactly as listed', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
      .mockResolvedValueOnce(json(201, event({ id: 31, eventCode: 'EVT-ARTS000001', category: 'Arts & Culture' })))
      .mockResolvedValue(json(200, page([])))
    const user = await openAdmin(fetchMock)
    await user.click(screen.getByRole('button', { name: 'New event' }))
    await fillEventForm(user, { ...validEvent, category: 'Arts & Culture' })
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    const [, init] = (await waitFor(() => { const calls = createCalls(fetchMock); expect(calls).toHaveLength(1); return calls }))[0]
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ category: 'Arts & Culture' })
  })

  test('creates an event without sending a code and announces the generated code', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    const created = event({ id: 30, eventCode: 'EVT-7K3QZ9M2TB', name: 'Rock Fest', venue: 'Arena',
      startsAt: '2027-05-01T19:00:00Z', ticketPrice: 2500.5, totalCapacity: 500, availableSeats: 500 })
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
      .mockResolvedValueOnce(json(201, created)).mockResolvedValue(json(200, page([created])))
    const user = await openAdmin(fetchMock)
    const open = screen.getByRole('button', { name: 'New event' })
    await user.click(open)
    await fillEventForm(user, validEvent)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    const [, init] = (await waitFor(() => { const calls = createCalls(fetchMock); expect(calls).toHaveLength(1); return calls }))[0]
    expect(((init as RequestInit).headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ name: 'Rock Fest',
      venue: 'Arena', category: 'Music', startsAt: '2027-05-01T13:30:00Z', ticketPrice: 2500.5,
      totalCapacity: 500, coverImageUrl: null })
    const announcement = await screen.findByText('Event EVT-7K3QZ9M2TB created.')
    expect(announcement.closest('[aria-live="polite"]')).not.toBeNull()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['events'] })
    expect(await screen.findByRole('article', { name: /EVT-7K3QZ9M2TB/ })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'New event' })).not.toBeInTheDocument()
    expect(open).toHaveFocus()
  })

  test('prevents duplicate create submissions while the request is pending', async () => {
    let resolveCreate!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveCreate = resolve }))
      .mockResolvedValue(json(200, page([])))
    const user = await openAdmin(fetchMock)
    await user.click(screen.getByRole('button', { name: 'New event' }))
    await fillEventForm(user, validEvent)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    const pending = screen.getByRole('button', { name: /creating/i })
    expect(pending).toBeDisabled()
    await user.click(pending)
    expect(createCalls(fetchMock)).toHaveLength(1)
    resolveCreate(json(201, event({ id: 30, eventCode: 'ROCK-2027' })))
    expect(await screen.findByText('Event ROCK-2027 created.')).toBeInTheDocument()
  })

  test.each([
    [503, 'Could not generate a unique event code. Please try again.'],
    [400, 'Invalid request content.'],
  ])('shows the %i server error and keeps the entered values', async (status, detail) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
      .mockResolvedValueOnce(problem(status, detail))
    const user = await openAdmin(fetchMock)
    await user.click(screen.getByRole('button', { name: 'New event' }))
    await fillEventForm(user, validEvent)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
    expect(screen.getByLabelText('Event name')).toHaveValue('Rock Fest')
    expect(screen.getByRole('button', { name: 'Create event' })).toBeEnabled()
    expect(screen.queryByText(/created\./)).not.toBeInTheDocument()
  })
})
