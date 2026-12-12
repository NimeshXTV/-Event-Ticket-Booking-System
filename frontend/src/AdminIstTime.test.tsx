import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '1', role: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const login = () => json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 3600 })
const event = (startsAt: string) => ({
  id: 17, eventCode: 'EVT-IST0000001', name: 'Diwali Gala', venue: 'City Hall', category: 'Music', startsAt,
  ticketPrice: 1499.00, currency: 'INR', totalCapacity: 100, availableSeats: 100, coverImageUrl: null,
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
})
const page = (content: unknown[]) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: 1, hasNext: false, hasPrevious: false,
})
const sent = (fetchMock: ReturnType<typeof vi.fn>, method: string) => fetchMock.mock.calls
  .filter(([, init]) => (init as RequestInit | undefined)?.method === method)
  .map(([, init]) => JSON.parse(String((init as RequestInit).body)))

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

async function createWithStart(fetchMock: ReturnType<typeof vi.fn>, startsAt: string) {
  const user = await openAdmin(fetchMock)
  await user.click(screen.getByRole('button', { name: 'New event' }))
  await user.type(screen.getByLabelText('Event name'), 'Diwali Gala')
  await user.type(screen.getByLabelText('Venue'), 'City Hall')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Music')
  fireEvent.change(screen.getByLabelText('Starts at (IST)'), { target: { value: startsAt } })
  await user.type(screen.getByLabelText('Ticket price (INR)'), '1499')
  await user.type(screen.getByLabelText('Initial capacity'), '100')
  await user.click(screen.getByRole('button', { name: 'Create event' }))
  return user
}

// Each zone with its UTC offset on 1 January 2027, as Date.getTimezoneOffset() reports it.
const browserZones: [string, number][] = [
  ['Asia/Kolkata', -330], ['America/Los_Angeles', 480], ['Pacific/Kiritimati', -840],
]

describe.each(browserZones)('administrator times in IST when the browser time zone is %s', (timeZone, offsetMinutes) => {
  beforeAll(() => { vi.stubEnv('TZ', timeZone) })
  afterAll(() => { vi.unstubAllEnvs() })
  beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  test('the browser time zone really is switched for this run', () => {
    expect(new Date(2027, 0, 1).getTimezoneOffset()).toBe(offsetMinutes)
  })

  test.each([
    ['an evening start', '2026-12-25T18:00', '2026-12-25T12:30:00Z'],
    ['a start just after midnight on New Year', '2027-01-01T00:15', '2026-12-31T18:45:00Z'],
    ['a start on a leap day', '2028-02-29T03:00', '2028-02-28T21:30:00Z'],
    ['a start on the first of a month', '2027-04-01T05:29', '2027-03-31T23:59:00Z'],
  ])('interprets %s entered in IST and sends the UTC instant', async (_case, entered, expected) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
      .mockResolvedValueOnce(json(201, event(expected))).mockResolvedValue(json(200, page([])))
    await createWithStart(fetchMock, entered)
    await waitFor(() => expect(sent(fetchMock, 'POST').filter(body => 'startsAt' in body)).toHaveLength(1))
    expect(sent(fetchMock, 'POST').find(body => 'startsAt' in body)).toMatchObject({ startsAt: expected })
  })

  test('rejects a start that is in the past in IST even though it would be future in UTC', async () => {
    const istWallClockAnHourAgo = new Date(Date.now() + (330 - 60) * 60_000).toISOString().slice(0, 16)
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([])))
    await createWithStart(fetchMock, istWallClockAnHourAgo)
    expect(screen.getByText('Start time must be in the future.')).toBeInTheDocument()
    expect(sent(fetchMock, 'POST').filter(body => 'startsAt' in body)).toHaveLength(0)
  })

  test('lists events in IST and pre-fills the edit form with the IST wall time', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValue(json(200, page([event('2026-12-25T12:30:00Z')])))
    const user = await openAdmin(fetchMock)
    const row = await screen.findByRole('article', { name: /EVT-IST0000001/ })
    expect(within(row).getByText(/25 Dec 2026, 6:00 PM IST/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit EVT-IST0000001' }))
    expect(screen.getByLabelText('Starts at (IST)')).toHaveValue('2026-12-25T18:00')
  })

  test('saving an unchanged IST start keeps the exact original instant and precision', async () => {
    const original = '2026-12-25T12:30:00.123456Z'
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event(original)])))
      .mockResolvedValueOnce(json(200, event(original))).mockResolvedValue(json(200, page([event(original)])))
    const user = await openAdmin(fetchMock)
    await user.click(await screen.findByRole('button', { name: 'Edit EVT-IST0000001' }))
    expect(screen.getByLabelText('Starts at (IST)')).toHaveValue('2026-12-25T18:00')
    await user.clear(screen.getByLabelText('Event name'))
    await user.type(screen.getByLabelText('Event name'), 'Diwali Gala Live')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(sent(fetchMock, 'PUT')).toHaveLength(1))
    expect(sent(fetchMock, 'PUT')[0]).toMatchObject({ startsAt: original, name: 'Diwali Gala Live' })
  })
})
