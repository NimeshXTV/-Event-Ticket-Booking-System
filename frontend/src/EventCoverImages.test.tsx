import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: '42', role: 'USER', exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})
const login = () => json(200, { accessToken: token, tokenType: 'Bearer', expiresIn: 3600 })
let nextId = 1
const event = (overrides: Record<string, unknown>) => ({
  id: nextId++, eventCode: `EVT-${nextId}`, name: `Event ${nextId}`, venue: 'City Hall', category: 'Music',
  startsAt: '2027-01-15T18:30:00Z', ticketPrice: 1499.00, currency: 'INR', totalCapacity: 100, availableSeats: 12,
  coverImageUrl: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', ...overrides,
})
const page = (content: unknown[]) => ({
  content, page: 0, size: 20, totalElements: content.length, totalPages: 1, hasNext: false, hasPrevious: false,
})
const cover = (file: string) => expect.stringMatching(new RegExp(`covers/${file}\\.webp$`))

async function signIn(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  window.history.replaceState({}, '', '/login')
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'member@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'correctPassword')
  await user.click(screen.getByRole('button', { name: /^sign in/i }))
  await screen.findByRole('navigation', { name: 'Main navigation' })
  return user
}

async function catalogWith(events: unknown[]) {
  const user = await signIn(vi.fn().mockResolvedValueOnce(login()).mockResolvedValue(json(200, page(events))))
  await user.click(screen.getByRole('link', { name: 'Discover' }))
  await screen.findByRole('heading', { name: 'Upcoming events', level: 1 })
}

const cardImage = (name: string) =>
  (screen.getByText(name).closest('article') as HTMLElement).querySelector('.event-cover img')

beforeEach(() => { cleanup(); nextId = 1 })
afterEach(() => vi.unstubAllGlobals())

describe('event cover images', () => {
  test('an administrator image takes precedence and is described by the event name', async () => {
    await catalogWith([event({ name: 'Own Cover', category: 'Sports', coverImageUrl: 'https://images.example.test/own.jpg' })])
    const image = screen.getByRole('img', { name: 'Own Cover' })
    expect(image).toHaveAttribute('src', 'https://images.example.test/own.jpg')
    expect(image).toHaveAttribute('loading', 'lazy')
  })

  test('each of the ten categories gets its own decorative default photograph', async () => {
    const categories: [string, string][] = [
      ['Music', 'music'], ['Technology', 'technology'], ['Sports', 'sports'], ['Comedy', 'comedy'],
      ['Arts & Culture', 'arts-culture'], ['Business', 'business'], ['Education', 'education'],
      ['Food & Drink', 'food-drink'], ['Gaming', 'gaming'], ['Other', 'other'],
    ]
    await catalogWith(categories.map(([category]) => event({ name: `${category} night`, category })))
    for (const [category, file] of categories) {
      const image = cardImage(`${category} night`)
      expect(image).toHaveAttribute('src', cover(file))
      expect(image).toHaveAttribute('alt', '')
      expect(image).toHaveAttribute('loading', 'lazy')
      expect(image).toHaveAttribute('width')
      expect(image).toHaveAttribute('height')
    }
  })

  test('blank image URLs use the category photograph', async () => {
    await catalogWith([event({ name: 'Blank Url', category: 'Comedy', coverImageUrl: '   ' }),
      event({ name: 'Empty Url', category: 'Gaming', coverImageUrl: '' })])
    expect(cardImage('Blank Url')).toHaveAttribute('src', cover('comedy'))
    expect(cardImage('Empty Url')).toHaveAttribute('src', cover('gaming'))
  })

  test('category matching ignores case and surrounding spaces and maps known legacy names', async () => {
    await catalogWith([
      event({ name: 'Lower', category: 'music' }), event({ name: 'Upper', category: '  FOOD & DRINK ' }),
      event({ name: 'Mixed', category: 'arts & CULTURE' }), event({ name: 'Legacy Concert', category: 'CONCERT' }),
      event({ name: 'Legacy Theatre', category: 'Theatre' }), event({ name: 'Unknown', category: 'Poetry Slam' }),
    ])
    expect(cardImage('Lower')).toHaveAttribute('src', cover('music'))
    expect(cardImage('Upper')).toHaveAttribute('src', cover('food-drink'))
    expect(cardImage('Mixed')).toHaveAttribute('src', cover('arts-culture'))
    expect(cardImage('Legacy Concert')).toHaveAttribute('src', cover('music'))
    expect(cardImage('Legacy Theatre')).toHaveAttribute('src', cover('arts-culture'))
    expect(cardImage('Unknown')).toHaveAttribute('src', cover('other'))
  })

  test('a failing administrator image falls back to the category, then the generic photograph, then text, once each', async () => {
    await catalogWith([event({ name: 'Broken Cover', category: 'Business', coverImageUrl: 'https://images.example.test/missing.jpg' })])
    const card = screen.getByText('Broken Cover').closest('article') as HTMLElement
    fireEvent.error(within(card).getByRole('img', { name: 'Broken Cover' }))
    expect(card.querySelector('.event-cover img')).toHaveAttribute('src', cover('business'))
    fireEvent.error(card.querySelector('.event-cover img') as HTMLElement)
    expect(card.querySelector('.event-cover img')).toHaveAttribute('src', cover('other'))
    fireEvent.error(card.querySelector('.event-cover img') as HTMLElement)
    expect(card.querySelector('.event-cover img')).toBeNull()
    expect(within(card).getByText('No image available')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: /book/i })).toBeEnabled()
  })

  test('the generic photograph is not retried when it is also the category photograph', async () => {
    await catalogWith([event({ name: 'Other Broken', category: 'Other', coverImageUrl: 'https://images.example.test/missing.jpg' })])
    const card = screen.getByText('Other Broken').closest('article') as HTMLElement
    fireEvent.error(within(card).getByRole('img', { name: 'Other Broken' }))
    expect(card.querySelector('.event-cover img')).toHaveAttribute('src', cover('other'))
    fireEvent.error(card.querySelector('.event-cover img') as HTMLElement)
    expect(card.querySelector('.event-cover img')).toBeNull()
    expect(within(card).getByText('No image available')).toBeInTheDocument()
  })

  test('event details use the same selection and fallback order as the cards', async () => {
    await signIn(vi.fn().mockResolvedValueOnce(login())
      .mockResolvedValue(json(200, event({ id: 7, name: 'Details Talk', category: 'Technology', coverImageUrl: null }))))
    window.history.pushState({}, '', '/events/7')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByRole('heading', { name: 'Details Talk', level: 1 })
    const detail = document.querySelector('.event-detail-cover') as HTMLElement
    const image = detail.querySelector('img') as HTMLElement
    expect(image).toHaveAttribute('src', cover('technology'))
    expect(image).toHaveAttribute('alt', '')
    expect(image).not.toHaveAttribute('loading', 'lazy')
    fireEvent.error(image)
    expect(detail.querySelector('img')).toHaveAttribute('src', cover('other'))
    fireEvent.error(detail.querySelector('img') as HTMLElement)
    expect(within(detail).getByText('No image available')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /book/i })).toBeEnabled()
  })
})
