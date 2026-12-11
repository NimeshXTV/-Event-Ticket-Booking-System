import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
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
const page = (content: unknown[]) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: content.length ? 1 : 0,
  hasNext: false, hasPrevious: false,
})
const problem = (status: number, detail: string) => json(status, { type: 'about:blank', title: 'Request failed', status, detail })
const seatCalls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls
  .filter(([url, init]) => String(url).endsWith('/api/events/17/add-seats') && (init as RequestInit | undefined)?.method === 'POST')

async function openSeats(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'admin@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  const trigger = await screen.findByRole('button', { name: 'Add seats to JAZZ-2027' })
  await user.click(trigger)
  return { user, trigger }
}

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('administrative seat additions', () => {
  test('opens a dedicated add-seats form showing current inventory with focus on the quantity', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    await openSeats(fetchMock)
    const form = screen.getByRole('form', { name: 'Add seats to JAZZ-2027' })
    expect(within(form).getByText('Currently 12 of 100 seats available.')).toBeInTheDocument()
    expect(within(form).getByLabelText('Seats to add')).toHaveFocus()
    expect(within(form).queryByLabelText('Event name')).not.toBeInTheDocument()
  })

  test.each(['', '0', '-5', '2.5', 'abc', '2147483648'])('rejects the quantity "%s" without sending a request', async value => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    const { user } = await openSeats(fetchMock)
    if (value) await user.type(screen.getByLabelText('Seats to add'), value)
    await user.click(screen.getByRole('button', { name: 'Add seats' }))
    expect(screen.getByText('Enter a whole number of seats from 1 to 2147483647.')).toBeInTheDocument()
    expect(screen.getByLabelText('Seats to add')).toHaveAttribute('aria-invalid', 'true')
    expect(seatCalls(fetchMock)).toHaveLength(0)
  })

  test('adds seats, displays the authoritative inventory, refreshes queries and restores focus', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    const updated = event({ totalCapacity: 120, availableSeats: 30 })
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, updated)).mockResolvedValue(json(200, page([updated])))
    const { user, trigger } = await openSeats(fetchMock)
    await user.type(screen.getByLabelText('Seats to add'), '20')
    await user.click(screen.getByRole('button', { name: 'Add seats' }))
    const [, init] = (await waitFor(() => { const calls = seatCalls(fetchMock); expect(calls).toHaveLength(1); return calls }))[0]
    expect(((init as RequestInit).headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ seats: 20 })
    const announcement = await screen.findByText('Added 20 seats to JAZZ-2027. Now 30 of 120 seats available.')
    expect(announcement.closest('[aria-live="polite"]')).not.toBeNull()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['events'] })
    expect(screen.queryByRole('form', { name: 'Add seats to JAZZ-2027' })).not.toBeInTheDocument()
    expect(await screen.findByText('30 of 120 seats available')).toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  test('prevents duplicate seat submissions while the request is pending', async () => {
    let resolveSeats!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveSeats = resolve }))
      .mockResolvedValue(json(200, page([event({ totalCapacity: 101, availableSeats: 13 })])))
    const { user } = await openSeats(fetchMock)
    await user.type(screen.getByLabelText('Seats to add'), '1')
    await user.click(screen.getByRole('button', { name: 'Add seats' }))
    const pending = screen.getByRole('button', { name: /adding/i })
    expect(pending).toBeDisabled()
    await user.click(pending)
    expect(seatCalls(fetchMock)).toHaveLength(1)
    resolveSeats(json(200, event({ totalCapacity: 101, availableSeats: 13 })))
    expect(await screen.findByText('Added 1 seat to JAZZ-2027. Now 13 of 101 seats available.')).toBeInTheDocument()
  })

  test.each([
    [400, 'Seat capacity exceeds supported limit'],
    [404, 'Event not found'],
  ])('shows the %i response and keeps the quantity without changing inventory', async (status, detail) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(problem(status, detail))
    const { user } = await openSeats(fetchMock)
    await user.type(screen.getByLabelText('Seats to add'), '50')
    await user.click(screen.getByRole('button', { name: 'Add seats' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
    expect(screen.getByLabelText('Seats to add')).toHaveValue('50')
    expect(screen.getByText('12 of 100 seats available')).toBeInTheDocument()
    expect(screen.queryByText(/^Added /)).not.toBeInTheDocument()
  })

  test('cancel closes the add-seats form without a request and restores focus', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    const { user, trigger } = await openSeats(fetchMock)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Add seats to JAZZ-2027' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(seatCalls(fetchMock)).toHaveLength(0)
  })
})
