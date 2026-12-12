import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const jwt = (role: 'USER' | 'ADMIN', expiry = Math.floor(Date.now() / 1000) + 1800) =>
  `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role, exp: expiry }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})
const loginResponse = (role: 'USER' | 'ADMIN') => json(200, {
  accessToken: jwt(role), tokenType: 'Bearer', expiresIn: 1800,
})

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => vi.unstubAllGlobals())

async function signIn(role: 'USER' | 'ADMIN') {
  const user = userEvent.setup()
  const fetchMock = vi.fn().mockResolvedValue(loginResponse(role))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('navigation', { name: 'Main navigation' })
  return { user, fetchMock }
}

describe('authentication and routes', () => {
  test('redirects visitors from protected routes to login', () => {
    window.history.replaceState({}, '', '/bookings')
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
  })

  test('logs in a USER and shows authenticated navigation without an admin link', async () => {
    const { fetchMock } = await signIn('USER')
    expect(window.location.pathname).toBe('/app')
    expect(screen.getByRole('link', { name: 'Discover' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'My Bookings' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ email: 'member@example.com', password: 'correctPassword' }),
    }))
  })

  test('routes an ADMIN to admin space and protects it from USER access', async () => {
    await signIn('ADMIN')
    expect(window.location.pathname).toBe('/admin')
    expect(screen.getByRole('link', { name: 'Admin' })).toBeInTheDocument()
  })

  test('redirects a USER who directly opens the admin route', async () => {
    await signIn('USER')
    window.history.pushState({}, '', '/admin')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await waitFor(() => expect(window.location.pathname).toBe('/app'))
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
  })

  test('shows invalid credentials from ProblemDetail', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(401, {
      status: 401, title: 'Unauthorized', detail: 'Invalid credentials',
    })))
    render(<App />)
    await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'wrongPassword')
    await user.click(screen.getByRole('button', { name: /^sign in/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid credentials')
    expect(window.location.pathname).toBe('/login')
  })

  test('disables duplicate login submissions while the request is pending', async () => {
    const user = userEvent.setup()
    let resolve!: (value: Response) => void
    const fetchMock = vi.fn().mockImplementation(() => new Promise<Response>(done => { resolve = done }))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
    await user.click(screen.getByRole('button', { name: /^sign in/i }))
    expect(await screen.findByRole('button', { name: /signing in/i })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /signing in/i }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    resolve(loginResponse('USER'))
    await screen.findByRole('navigation', { name: 'Main navigation' })
  })

  test('logs out and returns to login; a reload stays signed out with no stored token', async () => {
    const { user } = await signIn('USER')
    await user.click(screen.getByRole('button', { name: /log out/i }))
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    window.history.replaceState({}, '', '/events')
    cleanup()
    render(<App />)
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })
})
