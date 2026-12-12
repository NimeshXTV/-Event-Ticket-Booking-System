import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import App from './App'
import { apiRequest } from './api/client'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '1', role: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const noContent = () => new Response(null, { status: 204 })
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
const deleteCalls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls
  .filter(([url, init]) => String(url).endsWith('/api/events/17') && (init as RequestInit | undefined)?.method === 'DELETE')

async function openDeletion(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'admin@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  const trigger = await screen.findByRole('button', { name: 'Delete JAZZ-2027' })
  await user.click(trigger)
  const dialog = await screen.findByRole('dialog', { name: 'Delete event' })
  return { user, trigger, dialog }
}

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('api client response bodies', () => {
  test('resolves an empty 204 No Content response without parsing a body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(noContent()))
    await expect(apiRequest('/api/events/17', { method: 'DELETE' })).resolves.toBeUndefined()
  })

  test('still parses JSON bodies of successful responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(200, { id: 17 })))
    await expect(apiRequest('/api/events/17')).resolves.toEqual({ id: 17 })
  })
})

describe('administrative event deletion', () => {
  test('confirms in an accessible dialog with contained focus, dismissal and focus restoration', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    const { user, trigger, dialog } = await openDeletion(fetchMock)
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByText(/Jazz Nights/)).toBeInTheDocument()
    expect(within(dialog).getByText(/JAZZ-2027/)).toBeInTheDocument()
    const keep = within(dialog).getByRole('button', { name: 'Keep event' })
    const confirm = within(dialog).getByRole('button', { name: 'Confirm deletion' })
    expect(keep).toHaveFocus()
    await user.tab(); expect(confirm).toHaveFocus()
    await user.tab(); expect(keep).toHaveFocus()
    await user.tab({ shift: true }); expect(confirm).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    await user.click(trigger)
    await user.click(within(await screen.findByRole('dialog', { name: 'Delete event' })).getByRole('button', { name: 'Keep event' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(deleteCalls(fetchMock)).toHaveLength(0)
  })

  test('keeps focus inside the dialog after a backdrop click so background controls stay unreachable', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
    const { user, trigger, dialog } = await openDeletion(fetchMock)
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
    expect(deleteCalls(fetchMock)).toHaveLength(0)
  })

  test('keeps keyboard focus on the only enabled control after a deletion conflict', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(problem(409, 'Event cannot be deleted while confirmed bookings exist'))
    const { user, dialog } = await openDeletion(fetchMock)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deletion' }))
    await within(dialog).findByRole('alert')
    const keep = within(dialog).getByRole('button', { name: 'Keep event' })
    expect(within(dialog).getByRole('button', { name: 'Confirm deletion' })).toBeDisabled()
    await user.tab(); expect(keep).toHaveFocus()
    await user.tab(); expect(keep).toHaveFocus()
    await user.tab({ shift: true }); expect(keep).toHaveFocus()
  })

  test('deletes with an empty 204 response, announces it, refreshes queries and moves focus to the page heading', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(noContent()).mockResolvedValue(json(200, page([])))
    const { user, dialog } = await openDeletion(fetchMock)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deletion' }))
    const announcement = await screen.findByText('Event JAZZ-2027 deleted.')
    expect(announcement.closest('[aria-live="polite"]')).not.toBeNull()
    const [, init] = deleteCalls(fetchMock)[0]
    expect(((init as RequestInit).headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['events'] })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByText(/no upcoming events/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Event management' })).toHaveFocus()
  })

  test('prevents duplicate deletion and ignores Escape while the request is pending', async () => {
    let resolveDelete!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveDelete = resolve }))
      .mockResolvedValue(json(200, page([])))
    const { user, dialog } = await openDeletion(fetchMock)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deletion' }))
    const pending = within(dialog).getByRole('button', { name: /deleting/i })
    expect(pending).toBeDisabled()
    await user.click(pending)
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Delete event' })).toBeInTheDocument()
    expect(deleteCalls(fetchMock)).toHaveLength(1)
    resolveDelete(noContent())
    expect(await screen.findByText('Event JAZZ-2027 deleted.')).toBeInTheDocument()
  })

  test('keeps keyboard focus inside the dialog while deletion is pending', async () => {
    let resolveDelete!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveDelete = resolve }))
      .mockResolvedValue(json(200, page([])))
    const { user, dialog } = await openDeletion(fetchMock)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deletion' }))
    await waitFor(() => expect(dialog).toHaveFocus())
    await user.tab()
    expect(dialog).toHaveFocus()
    await user.tab({ shift: true })
    expect(dialog).toHaveFocus()
    resolveDelete(noContent())
    expect(await screen.findByText('Event JAZZ-2027 deleted.')).toBeInTheDocument()
  })

  test('shows a booking conflict, keeps the event listed and blocks resubmission', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(problem(409, 'Event cannot be deleted while confirmed bookings exist'))
    const { user, dialog } = await openDeletion(fetchMock)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deletion' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Event cannot be deleted while confirmed bookings exist')
    const confirm = within(dialog).getByRole('button', { name: 'Confirm deletion' })
    expect(confirm).toBeDisabled()
    await user.click(confirm)
    expect(deleteCalls(fetchMock)).toHaveLength(1)
    expect(screen.getByRole('article', { name: /JAZZ-2027/ })).toBeInTheDocument()
    expect(screen.queryByText(/deleted\./)).not.toBeInTheDocument()
  })

  test('shows a not-found error without removing the event from the interface', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, page([event()])))
      .mockResolvedValueOnce(problem(404, 'Event not found'))
    const { user, dialog } = await openDeletion(fetchMock)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deletion' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Event not found')
    expect(screen.getByRole('article', { name: /JAZZ-2027/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/deleted\./)).not.toBeInTheDocument())
  })
})
