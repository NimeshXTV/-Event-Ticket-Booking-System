import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const THEME_KEY = 'eventbook.theme'
const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})
const emptyPage = { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0, hasNext: false, hasPrevious: false }
const theme = () => document.documentElement.dataset.theme

function renderAt(path: string) {
  window.history.replaceState({}, '', path)
  return render(<App />)
}

beforeEach(() => {
  cleanup()
  localStorage.clear()
  delete document.documentElement.dataset.theme
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('application theme state', () => {
  test('first-time visitors get the light theme and nothing is written to storage', () => {
    renderAt('/login')
    expect(theme()).toBe('light')
    expect(localStorage.length).toBe(0)
  })

  test('restores a saved dark theme on load', () => {
    localStorage.setItem(THEME_KEY, 'dark')
    renderAt('/register')
    expect(theme()).toBe('dark')
  })

  test('restores a saved light theme on load', () => {
    localStorage.setItem(THEME_KEY, 'light')
    document.documentElement.dataset.theme = 'dark'
    renderAt('/login')
    expect(theme()).toBe('light')
  })

  test.each(['DARK', 'purple', '', '{"theme":"dark"}'])('falls back to light for the invalid stored value %j', value => {
    localStorage.setItem(THEME_KEY, value)
    renderAt('/login')
    expect(theme()).toBe('light')
  })

  test('falls back to light and still renders when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage disabled') })
    renderAt('/login')
    expect(theme()).toBe('light')
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
  })

  test('keeps the saved theme while navigating between signed-in routes', async () => {
    localStorage.setItem(THEME_KEY, 'dark')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 3600 }))
      .mockResolvedValue(json(200, emptyPage)))
    const user = userEvent.setup()
    renderAt('/login')
    await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
    await user.click(screen.getByRole('button', { name: /^sign in/i }))
    await screen.findByRole('navigation', { name: 'Main navigation' })
    expect(theme()).toBe('dark')
    await user.click(screen.getByRole('link', { name: 'Discover' }))
    await screen.findByRole('heading', { name: 'Upcoming events', level: 1 })
    expect(theme()).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
  })
})
