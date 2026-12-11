import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { ApiError, apiRequest } from './api/client'

const response = (accessToken: string) => new Response(JSON.stringify({
  accessToken, tokenType: 'Bearer', expiresIn: 1800,
}), { status: 200, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => { cleanup(); window.history.replaceState({}, '', '/login') })
afterEach(() => vi.unstubAllGlobals())

async function submitLogin() {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
}

describe('authentication boundaries', () => {
  test('validates required and malformed login fields before making a request', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await user.click(screen.getByRole('button', { name: /^sign in/i }))
    expect(screen.getByText('Email is required')).toBeInTheDocument()
    expect(screen.getByText('Password is required')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'invalid-email' } })
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'correctPassword' } })
    await user.click(screen.getByRole('button', { name: /^sign in/i }))
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('rejects login passwords exceeding the BCrypt UTF-8 byte limit', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'member@example.com' } })
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'é'.repeat(37) } })
    await user.click(screen.getByRole('button', { name: /^sign in/i }))
    expect(screen.getByText('Password must be at most 72 UTF-8 bytes')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('rejects a malformed JWT returned by login without opening a session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response('not-a-jwt')))
    render(<App />)
    await submitLogin()
    expect(await screen.findByRole('alert')).toHaveTextContent('The server returned an invalid session')
    expect(window.location.pathname).toBe('/login')
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).not.toBeInTheDocument()
  })

  test('rejects a JWT already expired when login responds', async () => {
    const token = `${btoa('{}')}.${btoa(JSON.stringify({
      sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) - 60,
    }))}.signature`
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(token)))
    render(<App />)
    await submitLogin()
    expect(await screen.findByRole('alert')).toHaveTextContent('The server returned an invalid session')
    expect(window.location.pathname).toBe('/login')
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).not.toBeInTheDocument()
  })

  test('turns a network failure into a safe API error and keeps the login form available', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('private transport detail'))
    vi.stubGlobal('fetch', fetchMock)
    await expect(apiRequest('/api/auth/login', { method: 'POST' })).rejects.toMatchObject({
      status: 0, problem: { detail: 'Unable to reach the server. Please try again.' },
    } satisfies Partial<ApiError>)
    render(<App />)
    await submitLogin()
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to reach the server. Please try again.')
    expect(screen.queryByText('private transport detail')).not.toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
