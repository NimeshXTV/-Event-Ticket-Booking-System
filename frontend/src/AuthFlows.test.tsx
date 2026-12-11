import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const response = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  })

beforeEach(() => {
  cleanup()
  window.history.replaceState({}, '', '/register')
})

afterEach(() => vi.unstubAllGlobals())

describe('registration', () => {
  test('validates fields before submitting and signs in through the login page after success', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue(response(201, {
      id: 7, name: 'Nimesh', email: 'nimesh@example.com', role: 'USER', createdAt: '2026-12-11T00:00:00Z',
    }))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)

    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByText(/name is required/i)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText(/^name$/i), 'Nimesh')
    await user.type(screen.getByLabelText(/^email$/i), 'Nimesh@Example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'securePass123')
    await user.click(screen.getByRole('button', { name: /create account/i }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/register', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ name: 'Nimesh', email: 'Nimesh@Example.com', password: 'securePass123' }),
    }))
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
    expect(screen.getByText(/account created/i)).toBeInTheDocument()
  })

  test('shows a duplicate email problem without losing the entered values', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(409, {
      type: 'about:blank', title: 'Conflict', status: 409, detail: 'Email is already registered',
    })))
    render(<App />)
    await user.type(screen.getByLabelText(/^name$/i), 'Nimesh')
    await user.type(screen.getByLabelText(/^email$/i), 'nimesh@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'securePass123')
    expect(screen.getByLabelText(/^email$/i)).toHaveValue('nimesh@example.com')
    expect(screen.getByLabelText(/^password$/i)).toHaveValue('securePass123')
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Email is already registered')
    expect(screen.getByLabelText(/^email$/i)).toHaveValue('nimesh@example.com')
  })
})
