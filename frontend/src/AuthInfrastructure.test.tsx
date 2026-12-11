import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/auth-state'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 1800 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
})

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

function Probe({ cache }: { cache: QueryClient }) {
  const auth = useAuth() as ReturnType<typeof useAuth> & { notice?: string }
  return <div>
    <span data-testid="identity">{auth.identity?.id || 'guest'}</span>
    <span data-testid="notice">{auth.notice || ''}</span>
    <span data-testid="cache">{String(cache.getQueryData(['my-bookings']) || '')}</span>
    <button onClick={() => void auth.login('member@example.com', 'correctPassword')}>Sign in</button>
    <button onClick={() => { cache.setQueryData(['my-bookings'], 'private data') }}>Seed cache</button>
    <button onClick={() => void auth.request('/api/bookings/me').catch(() => {})}>Load bookings</button>
    <button onClick={auth.logout}>Log out</button>
  </div>
}

test('attaches the bearer token, clears private cache, and explains an expired session', async () => {
  const user = userEvent.setup()
  const cache = new QueryClient()
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 1800 }))
    .mockResolvedValueOnce(json(401, { status: 401, detail: 'Authentication required' }))
  vi.stubGlobal('fetch', fetchMock)
  render(<QueryClientProvider client={cache}><AuthProvider><Probe cache={cache} /></AuthProvider></QueryClientProvider>)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  await waitFor(() => expect(screen.getByTestId('identity')).toHaveTextContent('42'))
  await user.click(screen.getByRole('button', { name: 'Seed cache' }))
  expect(cache.getQueryData(['my-bookings'])).toBe('private data')
  await user.click(screen.getByRole('button', { name: 'Load bookings' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  const [, options] = fetchMock.mock.calls[1]
  expect((options.headers as Headers).get('Authorization')).toBe(`Bearer ${token}`)
  await waitFor(() => expect(screen.getByTestId('identity')).toHaveTextContent('guest'))
  expect(cache.getQueryData(['my-bookings'])).toBeUndefined()
  expect(screen.getByTestId('notice')).toHaveTextContent(/session expired/i)
})

test('logout clears user-specific query data', async () => {
  const user = userEvent.setup()
  const cache = new QueryClient()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 1800 })))
  render(<QueryClientProvider client={cache}><AuthProvider><Probe cache={cache} /></AuthProvider></QueryClientProvider>)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  await waitFor(() => expect(screen.getByTestId('identity')).toHaveTextContent('42'))
  await user.click(screen.getByRole('button', { name: 'Seed cache' }))
  await user.click(screen.getByRole('button', { name: 'Log out' }))
  expect(cache.getQueryData(['my-bookings'])).toBeUndefined()
  expect(screen.getByTestId('identity')).toHaveTextContent('guest')
})

test('token expiration ends the session at the JWT exp time', async () => {
  const now = Date.now()
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const shortToken = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(now / 1000) + 2 }))}.signature`
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { accessToken: shortToken, tokenType: 'Bearer', expiresIn: 2 })))
  const cache = new QueryClient()
  render(<QueryClientProvider client={cache}><AuthProvider><Probe cache={cache} /></AuthProvider></QueryClientProvider>)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign in' })) })
  expect(screen.getByTestId('identity')).toHaveTextContent('42')
  act(() => vi.advanceTimersByTime(2000))
  expect(screen.getByTestId('identity')).toHaveTextContent('guest')
  expect(screen.getByTestId('notice')).toHaveTextContent(/session expired/i)
})
