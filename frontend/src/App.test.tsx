import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import App from './App'

test('offers a sign-in route for visitors', () => {
  window.history.replaceState({}, '', '/login')
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
})
