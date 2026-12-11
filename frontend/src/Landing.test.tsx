import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => vi.unstubAllGlobals())

async function openLanding() {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 1800 }))
    .mockResolvedValue(json(200, [])))
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('heading', { level: 1, name: 'The best moments start here.' })
  return user
}

describe('authenticated landing page', () => {
  test('describes available features without announcing them as upcoming', async () => {
    await openLanding()
    const main = screen.getByRole('main')
    expect(within(main).queryAllByText(/next phase|coming next|coming later|look ahead/i)).toHaveLength(0)
    expect(within(main).getByText(/discover upcoming events, book seats and manage your bookings/i)).toBeInTheDocument()
  })

  test('links to event discovery and booking history', async () => {
    await openLanding()
    const main = screen.getByRole('main')
    expect(within(main).getByRole('link', { name: /browse upcoming events/i })).toHaveAttribute('href', '/events')
    expect(within(main).getByRole('link', { name: 'Find an event' })).toHaveAttribute('href', '/events')
    expect(within(main).getByRole('link', { name: 'View my bookings' })).toHaveAttribute('href', '/bookings')
  })

  test('navigates to My Bookings from the landing page', async () => {
    const user = await openLanding()
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'View my bookings' }))
    expect(window.location.pathname).toBe('/bookings')
    expect(await screen.findByRole('heading', { level: 1, name: /my bookings/i })).toBeInTheDocument()
  })
})
