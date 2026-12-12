import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const THEME_KEY = 'eventbook.theme'
const tokenFor = (role: 'USER' | 'ADMIN') =>
  `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role, exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})
const emptyPage = { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0, hasNext: false, hasPrevious: false }
const theme = () => document.documentElement.dataset.theme
const toDark = () => screen.getByRole('button', { name: 'Switch to dark theme' })
const toLight = () => screen.getByRole('button', { name: 'Switch to light theme' })

function renderAt(path: string) {
  window.history.replaceState({}, '', path)
  return render(<App />)
}

async function signIn(role: 'USER' | 'ADMIN') {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(200, { accessToken: tokenFor(role), tokenType: 'Bearer', expiresIn: 3600 }))
    .mockImplementation((input: RequestInfo | URL) =>
      Promise.resolve(json(200, String(input).includes('/api/bookings/me') ? [] : emptyPage))))
  const user = userEvent.setup()
  if (!screen.queryByLabelText(/^email$/i)) renderAt('/login')
  await user.type(screen.getByLabelText(/^email$/i), 'person@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('navigation', { name: 'Main navigation' })
  return user
}

beforeEach(() => {
  cleanup()
  localStorage.clear()
  delete document.documentElement.dataset.theme
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('theme toggle', () => {
  test.each(['/login', '/register'])('guests on %s can switch to dark and back immediately', async path => {
    const user = userEvent.setup()
    renderAt(path)
    await user.click(toDark())
    expect(theme()).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    await user.click(toLight())
    expect(theme()).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
  })

  test.each([['customers', 'USER'], ['administrators', 'ADMIN']] as const)(
    '%s can switch the theme from the navigation header', async (_who, role) => {
      const user = await signIn(role)
      const header = screen.getByRole('banner')
      expect(header).toContainElement(toDark())
      await user.click(toDark())
      expect(theme()).toBe('dark')
      expect(header).toContainElement(toLight())
      if (role === 'ADMIN') expect(screen.getByRole('link', { name: 'Admin' })).toBeInTheDocument()
    })

  test('works from the keyboard with Enter and Space and keeps focus on the toggle', async () => {
    const user = userEvent.setup()
    renderAt('/login')
    for (let step = 0; step < 15 && document.activeElement !== toDark(); step += 1) await user.tab()
    expect(toDark()).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(theme()).toBe('dark')
    expect(toLight()).toHaveFocus()
    await user.keyboard(' ')
    expect(theme()).toBe('light')
    expect(toDark()).toHaveFocus()
  })

  test('the chosen theme survives signing in, navigating, signing out and a reload', async () => {
    const user = userEvent.setup()
    renderAt('/login')
    await user.click(toDark())
    await signIn('USER')
    expect(theme()).toBe('dark')
    expect(toLight()).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'My Bookings' }))
    expect(theme()).toBe('dark')
    await user.click(screen.getByRole('button', { name: /log out/i }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(theme()).toBe('dark')
    cleanup()
    delete document.documentElement.dataset.theme
    renderAt('/login')
    expect(theme()).toBe('dark')
    expect(toLight()).toBeInTheDocument()
    expect(sessionStorage.length).toBe(0)
  })

  test('still switches when the preference cannot be saved', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota exceeded') })
    const user = userEvent.setup()
    renderAt('/login')
    await user.click(toDark())
    expect(theme()).toBe('dark')
    expect(toLight()).toBeInTheDocument()
  })
})
