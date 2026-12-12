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
  startsAt: '2027-01-15T18:30:00.123456Z', ticketPrice: 1499.00, currency: 'INR',
  totalCapacity: 100, availableSeats: 12, coverImageUrl: null,
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', ...overrides,
})
const page = (content: unknown[]) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: content.length ? 1 : 0,
  hasNext: false, hasPrevious: false,
})
const problem = (status: number, detail: string) => json(status, { type: 'about:blank', title: 'Request failed', status, detail })
const updateCalls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls
  .filter(([url, init]) => String(url).endsWith('/api/events/17') && (init as RequestInit | undefined)?.method === 'PUT')

async function openEditor(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'admin@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  const trigger = await screen.findByRole('button', { name: 'Edit JAZZ-2027' })
  await user.click(trigger)
  return { user, trigger }
}

async function replace(user: ReturnType<typeof userEvent.setup>, label: string, value: string) {
  await user.clear(screen.getByLabelText(label))
  await user.type(screen.getByLabelText(label), value)
}

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('administrative event editing', () => {
  test('prefills current values, shows the event code read-only and focuses the event name', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValueOnce(json(200, page([event({ coverImageUrl: 'https://images.example.com/jazz.jpg' })])))
    await openEditor(fetchMock)
    const form = screen.getByRole('form', { name: 'Edit JAZZ-2027' })
    expect(within(form).queryByRole('textbox', { name: /event code/i })).not.toBeInTheDocument()
    expect(within(form).getByText('JAZZ-2027')).toBeInTheDocument()
    expect(within(form).getByLabelText('Event name')).toHaveFocus()
    expect(within(form).getByLabelText('Event name')).toHaveValue('Jazz Nights')
    expect(within(form).getByLabelText('Venue')).toHaveValue('City Hall')
    expect(within(form).getByRole('combobox', { name: 'Category' })).toHaveValue('Music')
    expect(within(form).getByLabelText('Starts at (IST)')).toHaveValue('2027-01-16T00:00')
    expect(within(form).getByLabelText('Ticket price (INR)')).toHaveValue('1499.00')
    expect(within(form).getByLabelText('Cover image URL (optional)')).toHaveValue('https://images.example.com/jazz.jpg')
    expect(within(form).queryByLabelText(/capacity/i)).not.toBeInTheDocument()
    expect(within(form).queryByLabelText(/seats/i)).not.toBeInTheDocument()
  })

  test('sends only permitted fields and preserves the exact original start time when unchanged', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, event({ name: 'Jazz Nights Live', ticketPrice: 1799 })))
      .mockResolvedValue(json(200, page([event({ name: 'Jazz Nights Live', ticketPrice: 1799 })])))
    const { user } = await openEditor(fetchMock)
    await replace(user, 'Event name', 'Jazz Nights Live')
    await replace(user, 'Ticket price (INR)', '1799')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const [, init] = (await waitFor(() => { const calls = updateCalls(fetchMock); expect(calls).toHaveLength(1); return calls }))[0]
    expect(((init as RequestInit).headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ eventCode: 'JAZZ-2027', name: 'Jazz Nights Live',
      venue: 'City Hall', category: 'Music', startsAt: '2027-01-15T18:30:00.123456Z', ticketPrice: 1799, coverImageUrl: null })
  })

  test('changes the category through the predefined list', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, event({ category: 'Comedy' }))).mockResolvedValue(json(200, page([event()])))
    const { user } = await openEditor(fetchMock)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Comedy')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const [, init] = (await waitFor(() => { const calls = updateCalls(fetchMock); expect(calls).toHaveLength(1); return calls }))[0]
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ category: 'Comedy', eventCode: 'JAZZ-2027' })
  })

  test('keeps a legacy category unchanged unless the administrator picks another one', async () => {
    const legacy = event({ category: 'Showcase' })
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([legacy])))
      .mockResolvedValueOnce(json(200, legacy)).mockResolvedValue(json(200, page([legacy])))
    const { user } = await openEditor(fetchMock)
    const category = screen.getByRole('combobox', { name: 'Category' })
    expect(category).toHaveValue('Showcase')
    expect(within(category).getByRole('option', { name: 'Showcase (current, not in the standard list)' })).toBeInTheDocument()
    expect(within(category).getByRole('option', { name: 'Music' })).toBeInTheDocument()
    await replace(user, 'Event name', 'Jazz Showcase')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const [, init] = (await waitFor(() => { const calls = updateCalls(fetchMock); expect(calls).toHaveLength(1); return calls }))[0]
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ category: 'Showcase', name: 'Jazz Showcase' })
  })

  test('sends a changed IST start time as a UTC instant and a changed venue', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, event())).mockResolvedValue(json(200, page([event()])))
    const { user } = await openEditor(fetchMock)
    fireEvent.change(screen.getByLabelText('Starts at (IST)'), { target: { value: '2027-02-01T20:00' } })
    await replace(user, 'Venue', 'Opera House')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const [, init] = (await waitFor(() => { const calls = updateCalls(fetchMock); expect(calls).toHaveLength(1); return calls }))[0]
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ startsAt: '2027-02-01T14:30:00Z', venue: 'Opera House' })
  })

  test('announces a successful update, refreshes event queries and returns focus to the edit button', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    const updated = event({ name: 'Jazz Nights Live' })
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(json(200, updated)).mockResolvedValue(json(200, page([updated])))
    const { user } = await openEditor(fetchMock)
    await replace(user, 'Event name', 'Jazz Nights Live')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const announcement = await screen.findByText('Event JAZZ-2027 updated.')
    expect(announcement.closest('[aria-live="polite"]')).not.toBeNull()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['events'] })
    expect(screen.queryByRole('form', { name: 'Edit JAZZ-2027' })).not.toBeInTheDocument()
    expect(await screen.findByText('Jazz Nights Live')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit JAZZ-2027' })).toHaveFocus()
  })

  test('validates edits before sending a request', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    const { user } = await openEditor(fetchMock)
    await user.clear(screen.getByLabelText('Event name'))
    fireEvent.change(screen.getByLabelText('Starts at (IST)'), { target: { value: '2020-01-01T10:00' } })
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(screen.getByText('Event name is required.')).toBeInTheDocument()
    expect(screen.getByText('Start time must be in the future.')).toBeInTheDocument()
    expect(screen.queryByText(/capacity/i)).not.toBeInTheDocument()
    expect(updateCalls(fetchMock)).toHaveLength(0)
  })

  test('prevents duplicate save submissions while the request is pending', async () => {
    let resolveUpdate!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveUpdate = resolve }))
      .mockResolvedValue(json(200, page([event()])))
    const { user } = await openEditor(fetchMock)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const pending = screen.getByRole('button', { name: /saving/i })
    expect(pending).toBeDisabled()
    await user.click(pending)
    expect(updateCalls(fetchMock)).toHaveLength(1)
    resolveUpdate(json(200, event()))
    expect(await screen.findByText('Event JAZZ-2027 updated.')).toBeInTheDocument()
  })

  test.each([
    [409, 'Event date or venue cannot change while confirmed bookings exist'],
    [409, 'Event code already exists'],
    [400, 'Invalid request content.'],
  ])('shows the %i response "%s" and keeps the edits', async (status, detail) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(problem(status, detail))
    const { user } = await openEditor(fetchMock)
    await replace(user, 'Venue', 'Opera House')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
    expect(screen.getByLabelText('Venue')).toHaveValue('Opera House')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    expect(screen.queryByText(/updated\./)).not.toBeInTheDocument()
  })

  test('cancel closes without a request and restores focus; only one event form is open at a time', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    const { user, trigger } = await openEditor(fetchMock)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Edit JAZZ-2027' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'New event' }))
    await user.click(trigger)
    expect(screen.getAllByLabelText('Event name')).toHaveLength(1)
    expect(screen.getByRole('form', { name: 'Edit JAZZ-2027' })).toBeInTheDocument()
    expect(updateCalls(fetchMock)).toHaveLength(0)
  })
})
