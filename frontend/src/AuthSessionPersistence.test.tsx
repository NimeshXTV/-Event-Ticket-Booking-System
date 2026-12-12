import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const STORAGE_KEY = 'eventbook.accessToken'
const nowSeconds = () => Math.floor(Date.now() / 1000)
const jwt = (role: 'USER' | 'ADMIN', exp = nowSeconds() + 3600) =>
  `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role, exp }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const pending = () => vi.fn(() => new Promise<Response>(() => {}))

function reload(path: string) {
  cleanup()
  window.history.replaceState({}, '', path)
  render(<App />)
}

async function signIn(role: 'USER' | 'ADMIN', token = jwt(role)) {
  const user = userEvent.setup()
  const fetchMock = vi.fn().mockResolvedValueOnce(json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 3600 }))
    .mockImplementation(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('navigation', { name: 'Main navigation' })
  return { user, fetchMock, token }
}

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('session persistence across page reloads', () => {
  test('keeps a signed-in user signed in after a reload and reuses the original token', async () => {
    const { fetchMock, token } = await signIn('USER')
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe(token)
    fetchMock.mockClear()
    reload('/events')
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/events')
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(fetchMock.mock.calls.some(([path]) => String(path).endsWith('/api/auth/login'))).toBe(false)
    const headers = new Headers((fetchMock.mock.calls[0][1] as RequestInit).headers)
    expect(headers.get('Authorization')).toBe(`Bearer ${token}`)
  })

  test('restores role-based routing: ADMIN reaches admin, USER is redirected away', async () => {
    vi.stubGlobal('fetch', pending())
    sessionStorage.setItem(STORAGE_KEY, jwt('ADMIN'))
    reload('/admin')
    expect(window.location.pathname).toBe('/admin')
    expect(screen.getByRole('link', { name: 'Admin' })).toBeInTheDocument()

    sessionStorage.setItem(STORAGE_KEY, jwt('USER'))
    reload('/admin')
    await waitFor(() => expect(window.location.pathname).toBe('/app'))
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
  })

  test('clears an expired stored token and sends the visitor to sign in', async () => {
    vi.stubGlobal('fetch', pending())
    sessionStorage.setItem(STORAGE_KEY, jwt('USER', nowSeconds() - 1))
    reload('/bookings')
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  test('clears a malformed stored token and sends the visitor to sign in', async () => {
    vi.stubGlobal('fetch', pending())
    sessionStorage.setItem(STORAGE_KEY, 'not-a-jwt')
    reload('/bookings')
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  test('a reload does not extend the session: it still expires at the original exp', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date('2027-01-01T10:00:00Z'))
    vi.stubGlobal('fetch', pending())
    sessionStorage.setItem(STORAGE_KEY, jwt('USER', nowSeconds() + 90))
    act(() => vi.advanceTimersByTime(60_000))
    reload('/app')
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(29_000))
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1_000))
    expect(screen.getByText(/session expired/i)).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  test('an unauthorized response clears the restored session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(401, { status: 401, detail: 'Authentication required' })))
    sessionStorage.setItem(STORAGE_KEY, jwt('USER'))
    reload('/bookings')
    expect(await screen.findByText(/session expired/i)).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  test('logout clears the stored token so a reload stays signed out', async () => {
    const { user, token } = await signIn('USER')
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe(token)
    await user.click(screen.getByRole('button', { name: /log out/i }))
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
    reload('/bookings')
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
  })

  test('still signs in and out when session storage is unavailable', async () => {
    const blocked = () => { throw new DOMException('Storage disabled', 'SecurityError') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
    const { user } = await signIn('USER')
    expect(window.location.pathname).toBe('/app')
    await user.click(screen.getByRole('button', { name: /log out/i }))
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
  })
})
