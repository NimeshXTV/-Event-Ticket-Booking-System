import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../auth/auth-state'

type EventSummary = {
  id: number
  eventCode: string
  name: string
  venue: string
  category: string
  startsAt: string
  ticketPrice: number
  currency: 'INR'
  totalCapacity: number
  availableSeats: number
  coverImageUrl: string | null
  createdAt: string
  updatedAt: string
}

type EventPage = {
  content: EventSummary[]
  page: number
  size: number
  totalElements: number
  totalPages: number
  hasNext: boolean
  hasPrevious: boolean
}

const sortOptions = [
  { value: 'startsAt:asc', label: 'Date: soonest first' },
  { value: 'startsAt:desc', label: 'Date: latest first' },
  { value: 'ticketPrice:asc', label: 'Price: low to high' },
  { value: 'ticketPrice:desc', label: 'Price: high to low' },
  { value: 'name:asc', label: 'Name: A to Z' },
  { value: 'name:desc', label: 'Name: Z to A' },
]

const formatDate = (startsAt: string) => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(startsAt))

const formatPrice = (price: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
}).format(price)

function EventCard({ event }: { event: EventSummary }) {
  const soldOut = event.availableSeats === 0
  return <article className="event-card">
    <div className="event-cover">
      {event.coverImageUrl
        ? <img src={event.coverImageUrl} alt={event.name} loading="lazy" />
        : <span className="event-cover-fallback">No image available</span>}
    </div>
    <div className="event-card-body">
      <span className="event-category">{event.category}</span>
      <h2>{event.name}</h2>
      <p className="event-meta"><time dateTime={event.startsAt}>{formatDate(event.startsAt)} UTC</time></p>
      <p className="event-meta">{event.venue}</p>
      <div className="event-card-footer">
        <div><strong>{formatPrice(event.ticketPrice)}</strong>
          <span className="event-seats">{soldOut ? 'Sold out' : `${event.availableSeats} seats available`}</span></div>
        <button type="button" className="event-book-button" disabled aria-label={`Book tickets for ${event.name}`}
          title={soldOut ? 'Sold out' : 'Booking opens in a later phase'}>
          Book tickets
        </button>
      </div>
    </div>
  </article>
}

export function EventCatalogPage() {
  const { request } = useAuth()
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState('startsAt:asc')
  const [sortBy, direction] = sort.split(':')
  const catalog = useQuery({
    queryKey: ['event-catalog', page, sort],
    queryFn: () => request<EventPage>(`/api/events?page=${page}&size=20&sortBy=${sortBy}&direction=${direction}`),
  })

  return <section className="catalog-page">
    <div className="catalog-heading">
      <div><span className="overline">EXPLORE EVENTBOOK</span><h1>Upcoming events</h1>
        <p>Find your next moment, all in one place.</p></div>
      <div className="catalog-sort"><label htmlFor="catalog-sort">Sort events</label>
        <select id="catalog-sort" value={sort} onChange={event => { setSort(event.target.value); setPage(0) }}>
          {sortOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></div>
    </div>
    {catalog.isPending && <p className="catalog-state" role="status">Loading events…</p>}
    {catalog.isError && <div className="catalog-state" role="alert">
      <p>{catalog.error instanceof Error ? catalog.error.message : 'Could not load events.'}</p>
      <button type="button" className="catalog-control" onClick={() => void catalog.refetch()}>Retry</button>
    </div>}
    {catalog.isSuccess && <>
      {catalog.data.content.length === 0
        ? <p className="catalog-state">No upcoming events right now.</p>
        : <div className="event-grid">{catalog.data.content.map(event => <EventCard key={event.id} event={event} />)}</div>}
      {catalog.data.totalPages > 1 && <nav className="catalog-pagination" aria-label="Event pages">
        <button type="button" className="catalog-control" disabled={!catalog.data.hasPrevious}
          onClick={() => setPage(current => current - 1)}>Previous</button>
        <span>Page {catalog.data.page + 1} of {catalog.data.totalPages}</span>
        <button type="button" className="catalog-control" disabled={!catalog.data.hasNext}
          onClick={() => setPage(current => current + 1)}>Next</button>
      </nav>}
    </>}
  </section>
}
