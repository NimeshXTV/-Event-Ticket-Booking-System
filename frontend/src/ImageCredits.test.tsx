import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import attribution from './assets/covers/ATTRIBUTION.md?raw'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})
const emptyPage = { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0, hasNext: false, hasPrevious: false }

function renderAt(path: string) {
  window.history.replaceState({}, '', path)
  return render(<App />)
}
const entry = (category: string) => screen.getByRole('heading', { name: category, level: 2 }).closest('li') as HTMLElement

// Rows of the verified attribution table: | `file` | Category | [title](source) | author | [licence](url) or text | ... |
const attributionRows = attribution.split('\n').filter(line => line.startsWith('| `')).map(line => {
  const cells = line.split(/(?<!\\)\|/).slice(1, -1).map(cell => cell.trim())
  const source = /\]\((https:\/\/commons\.wikimedia\.org\/wiki\/[^\s]+)\)$/.exec(cells[2])?.[1]
  const licence = /^\[([^\]]+)\]/.exec(cells[4])?.[1] ?? cells[4]
  return { source, author: cells[3], licence }
})

beforeEach(() => { cleanup(); localStorage.clear() })
afterEach(() => vi.unstubAllGlobals())

describe('image credits', () => {
  test('guests reach the credits page from the sign-in page without signing in', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderAt('/login')
    await user.click(screen.getByRole('link', { name: 'Image credits' }))
    expect(window.location.pathname).toBe('/credits')
    expect(screen.getByRole('heading', { name: 'Image credits', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('the credits page opens directly for visitors who are not signed in', () => {
    renderAt('/credits')
    expect(window.location.pathname).toBe('/credits')
    expect(screen.getByRole('heading', { name: 'Image credits', level: 1 })).toBeInTheDocument()
  })

  test('signed-in visitors find the link in the page footer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 3600 }))
      .mockResolvedValue(json(200, emptyPage)))
    const user = userEvent.setup()
    renderAt('/login')
    await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
    await user.click(screen.getByRole('button', { name: /^sign in/i }))
    await screen.findByRole('navigation', { name: 'Main navigation' })
    await user.click(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Image credits' }))
    expect(screen.getByRole('heading', { name: 'Image credits', level: 1 })).toBeInTheDocument()
  })

  test('each photograph credits its title, source, creator, licence and the changes made', () => {
    renderAt('/credits')
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
    const music = entry('Music')
    expect(within(music).getByRole('link', { name: 'Beach-Please-2022-crowd-stage-lights-night-performance.jpg' }))
      .toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:Beach-Please-2022-crowd-stage-lights-night-performance.jpg')
    expect(within(music).getByText('PinkBeachPlanet')).toBeInTheDocument()
    expect(within(music).getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0')
    expect(within(music).getByText(/cropped to 3:2, resized to 1200 × 800 pixels and converted to WebP/i)).toBeInTheDocument()
    expect(within(music).getByText(/this adapted version is licensed under CC BY-SA 4.0/i)).toBeInTheDocument()
    const technology = entry('Technology')
    expect(within(technology).getByRole('link', { name: 'CC BY 3.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/3.0')
    expect(within(technology).queryByText(/adapted version is licensed/i)).not.toBeInTheDocument()
    const gaming = entry('Gaming')
    expect(within(gaming).getByRole('link', { name: 'CC0' })).toHaveAttribute('href', 'http://creativecommons.org/publicdomain/zero/1.0/deed.en')
    expect(within(gaming).getByText(/no attribution is required/i)).toBeInTheDocument()
    expect(within(entry('Business')).getByText('Public domain')).toBeInTheDocument()
    for (const link of screen.getAllByRole('link').filter(element => element.getAttribute('href')?.startsWith('http')))
      expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
  })

  test('lists exactly the photographs, sources, creators and licences verified in ATTRIBUTION.md', () => {
    renderAt('/credits')
    expect(attributionRows).toHaveLength(10)
    const page = screen.getByRole('main')
    for (const row of attributionRows) {
      expect(row.source).toBeDefined()
      expect(page.querySelector(`a[href="${row.source}"]`)).not.toBeNull()
      expect(within(page).getAllByText(row.author).length).toBeGreaterThan(0)
      expect(within(page).getAllByText(row.licence).length).toBeGreaterThan(0)
    }
  })
})
