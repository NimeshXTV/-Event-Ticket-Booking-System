import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const login = () => json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 1800 })
const event = (overrides: Record<string, unknown> = {}) => ({
  id: 17, eventCode: 'JAZZ-2027', name: 'Jazz Nights', venue: 'City Hall',
  category: 'Music', startsAt: '2027-03-01T18:30:00Z', coverImageUrl: null, ...overrides,
})
const booking = (overrides: Record<string, unknown> = {}) => ({
  id: 501, event: event(), tickets: 2, unitPrice: 1499, totalPrice: 2998,
  currency: 'INR', status: 'CONFIRMED', bookedAt: '2026-12-11T12:00:00Z',
  cancelledAt: null, ...overrides,
})
const cancelledResponse = () => ({
  id: 501, userId: 42, eventId: 17, tickets: 2, unitPrice: 1499, totalPrice: 2998,
  currency: 'INR', status: 'CANCELLED', bookedAt: '2026-12-11T12:00:00Z',
  cancelledAt: '2026-12-12T08:00:00Z',
})
const problem = (status: number, detail: string) => json(status, {
  type: 'about:blank', title: 'Request failed', status, detail, instance: '/api/bookings/501/cancel',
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
  await screen.findByText('Jazz Nights')
  return user
}

async function reviewCancellation(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Cancel booking #501' }))
  return screen.findByRole('dialog', { name: 'Cancel booking' })
}

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('booking cancellation', () => {
  test('offers cancellation only for confirmed bookings before their event starts', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [
      booking(), booking({ id: 502, status: 'CANCELLED', cancelledAt: '2026-12-12T08:00:00Z', event: event({ name: 'Other Show' }) }),
      booking({ id: 503, event: event({ name: 'Past Show', startsAt: '2020-01-01T00:00:00Z' }) }),
    ]))
    await openHistory(fetchMock)
    expect(screen.getByRole('button', { name: 'Cancel booking #501' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Cancel booking #502' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel booking #503' })).not.toBeInTheDocument()
  })

  test('requires an accessible confirmation dialog with contained focus and focus restoration', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
    const user = await openHistory(fetchMock)
    const trigger = screen.getByRole('button', { name: 'Cancel booking #501' })
    let dialog = await reviewCancellation(user)
    expect(within(dialog).getByText(/Jazz Nights/)).toBeInTheDocument()
    const keep = within(dialog).getByRole('button', { name: 'Keep booking' })
    const confirm = within(dialog).getByRole('button', { name: 'Confirm cancellation' })
    expect(keep).toHaveFocus()
    await user.tab(); expect(confirm).toHaveFocus()
    await user.tab(); expect(keep).toHaveFocus()
    await user.tab({ shift: true }); expect(confirm).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Keep booking' }))
    expect(trigger).toHaveFocus()
    expect(fetchMock.mock.calls.filter(args => String(args[0]).endsWith('/api/bookings/501/cancel'))).toHaveLength(0)
  })

  test('keeps focus inside the dialog after a backdrop click so background controls stay unreachable', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
    const user = await openHistory(fetchMock)
    const trigger = screen.getByRole('button', { name: 'Cancel booking #501' })
    const dialog = await reviewCancellation(user)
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

  test('keeps keyboard focus on the only enabled control after an uncertain outcome', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
      .mockRejectedValueOnce(new TypeError('connection closed'))
    const user = await openHistory(fetchMock)
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    await within(dialog).findByRole('alert')
    const keep = within(dialog).getByRole('button', { name: 'Keep booking' })
    expect(within(dialog).getByRole('button', { name: 'Confirm cancellation' })).toBeDisabled()
    await user.tab(); expect(keep).toHaveFocus()
    await user.tab(); expect(keep).toHaveFocus()
    await user.tab({ shift: true }); expect(keep).toHaveFocus()
  })

  test('submits once with authentication, then refreshes history and all event query families', async () => {
    let resolveCancel!: (value: Response) => void
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveCancel = resolve }))
      .mockResolvedValue(json(200, [booking({ status: 'CANCELLED', cancelledAt: cancelledResponse().cancelledAt })]))
    const user = await openHistory(fetchMock)
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    expect(within(dialog).getByRole('button', { name: /cancelling/i })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: /cancelling/i }))
    await user.tab()
    expect(dialog.contains(document.activeElement)).toBe(true)
    const calls = fetchMock.mock.calls.filter(args => String(args[0]).endsWith('/api/bookings/501/cancel'))
    expect(calls).toHaveLength(1)
    expect(calls[0][1].method).toBe('POST')
    expect((calls[0][1].headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    resolveCancel(json(200, cancelledResponse()))
    await waitFor(() => expect(screen.getByText('Cancelled')).toBeInTheDocument())
    expect(screen.getByText(/Unit price ₹\s?1,499/)).toBeInTheDocument()
    expect(screen.getByText(/Total ₹\s?2,998/)).toBeInTheDocument()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['bookings'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['events'] })
  })

  test.each([
    [400, 'Invalid cancellation request.'],
    [403, 'Booking belongs to another user.'],
    [404, 'Booking not found.'],
    [409, 'Event has started.'],
  ])('shows %i ProblemDetail without falsely cancelling the booking', async (status, detail) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
      .mockResolvedValueOnce(problem(status, detail)).mockResolvedValue(json(200, [booking()]))
    const user = await openHistory(fetchMock)
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(detail)
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    expect(screen.queryByText('Cancelled')).not.toBeInTheDocument()
  })

  async function conflictOnCancellation() {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
      .mockResolvedValueOnce(problem(409, 'Booking is already cancelled'))
      .mockResolvedValue(json(200, [booking({ status: 'CANCELLED', cancelledAt: cancelledResponse().cancelledAt })]))
    const user = await openHistory(fetchMock)
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Booking is already cancelled')
    return { user, dialog, fetchMock }
  }

  test('after a 409 conflict disables confirmation so the rejected request is not resent', async () => {
    const { user, dialog, fetchMock } = await conflictOnCancellation()
    const confirm = within(dialog).getByRole('button', { name: 'Confirm cancellation' })
    expect(confirm).toBeDisabled()
    await user.click(confirm)
    expect(fetchMock.mock.calls.filter(args => String(args[0]).endsWith('/api/bookings/501/cancel'))).toHaveLength(1)
  })

  test('after a 409 conflict refreshes booking history to show the server status', async () => {
    const { fetchMock } = await conflictOnCancellation()
    await waitFor(() => expect(screen.getByText('Cancelled')).toBeInTheDocument())
    expect(fetchMock.mock.calls.filter(args => String(args[0]).endsWith('/api/bookings/me'))).toHaveLength(2)
  })

  test('dismissing after a conflict removed the cancel button moves focus to the booking heading', async () => {
    const { user } = await conflictOnCancellation()
    await waitFor(() => expect(screen.getByText('Cancelled')).toBeInTheDocument())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Jazz Nights' })).toHaveFocus()
  })

  test('treats a network failure as uncertain and leaves history unchanged', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
      .mockRejectedValueOnce(new TypeError('connection closed'))
    const user = await openHistory(fetchMock)
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/may have completed/i)
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    expect(screen.queryByText('Cancelled')).not.toBeInTheDocument()
  })

  const successfulCancellation = () => vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [
    booking(), booking({ id: 502, event: event({ name: 'Other Show' }) }),
  ])).mockResolvedValueOnce(json(200, cancelledResponse()))
    .mockResolvedValue(json(200, [booking({ status: 'CANCELLED', cancelledAt: cancelledResponse().cancelledAt }),
      booking({ id: 502, event: event({ name: 'Other Show' }) })]))

  test('after successful cancellation moves focus to the affected booking heading and keeps it there', async () => {
    const user = await openHistory(successfulCancellation())
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const heading = screen.getByRole('heading', { name: 'Jazz Nights' })
    expect(heading).toHaveFocus()
    await waitFor(() => expect(within(heading.closest('article')!).getByText('Cancelled')).toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Jazz Nights' })).toHaveFocus()
  })

  test('after successful cancellation announces the result in a polite live region', async () => {
    const user = await openHistory(successfulCancellation())
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const announcement = await screen.findByText('Booking #501 has been cancelled.')
    expect(announcement.closest('[aria-live="polite"]')).not.toBeNull()
  })

  test('keeps confirmation disabled after an uncertain network outcome so no blind retry is sent', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
      .mockRejectedValueOnce(new TypeError('connection closed'))
    const user = await openHistory(fetchMock)
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    await within(dialog).findByRole('alert')
    const confirm = within(dialog).getByRole('button', { name: 'Confirm cancellation' })
    expect(confirm).toBeDisabled()
    await user.click(confirm)
    expect(fetchMock.mock.calls.filter(args => String(args[0]).endsWith('/api/bookings/501/cancel'))).toHaveLength(1)
  })

  test('ignores Escape while the cancellation request is pending', async () => {
    let resolveCancel!: (value: Response) => void
    const fetchMock = vi.fn().mockResolvedValueOnce(login()).mockResolvedValueOnce(json(200, [booking()]))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveCancel = resolve }))
      .mockResolvedValue(json(200, [booking({ status: 'CANCELLED', cancelledAt: cancelledResponse().cancelledAt })]))
    const user = await openHistory(fetchMock)
    const dialog = await reviewCancellation(user)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    expect(within(dialog).getByRole('button', { name: /cancelling/i })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Cancel booking' })).toBeInTheDocument()
    resolveCancel(json(200, cancelledResponse()))
    await waitFor(() => expect(screen.getByText('Cancelled')).toBeInTheDocument())
  })
})
