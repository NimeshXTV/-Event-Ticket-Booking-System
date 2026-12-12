import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-state'
import { ApiError } from '../api/client'
import { useModalFocus } from '../components/useModalFocus'
import { EVENT_CATEGORIES } from '../events/categories'
import { APP_TIME_ZONE, formatIst } from '../time/ist'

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

type SearchFilters = {
  name: string
  venue: string
  category: string
  dateFrom: string
  dateTo: string
  priceMin: string
  priceMax: string
}

const emptyFilters: SearchFilters = {
  name: '', venue: '', category: '', dateFrom: '', dateTo: '', priceMin: '', priceMax: '',
}

// Selecting this option reveals a text box, so customers can still filter by categories outside the
// predefined list (for example ones assigned before it existed). Its value is sent as the normal
// category parameter.
const CUSTOM_CATEGORY = '__custom__'

const sortOptions = [
  { value: 'startsAt:asc', label: 'Date: soonest first' },
  { value: 'startsAt:desc', label: 'Date: latest first' },
  { value: 'ticketPrice:asc', label: 'Price: low to high' },
  { value: 'ticketPrice:desc', label: 'Price: high to low' },
  { value: 'name:asc', label: 'Name: A to Z' },
  { value: 'name:desc', label: 'Name: Z to A' },
]

const formatPrice = (price: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
}).format(price)

const availableSeatsLabel = (seats: number) => seats === 0
  ? 'Sold out' : `${seats} ${seats === 1 ? 'seat' : 'seats'} available`

type BookingResponse = {
  id: number
  eventId: number
  tickets: number
  totalPrice: number
  currency: 'INR'
  status: 'CONFIRMED'
}

function newBookingKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

function BookingReview({ event, onClose, onConfirmed }: {
  event: EventSummary
  onClose: () => void
  onConfirmed: (booking: BookingResponse) => void
}) {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  const [quantity, setQuantity] = useState('1')
  const [error, setError] = useState('')
  const [ambiguous, setAmbiguous] = useState(false)
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const key = useRef(newBookingKey())
  const intent = useRef<number | null>(null)
  const count = Number(quantity)
  const valid = Number.isSafeInteger(count) && count >= 1 && count <= event.availableSeats

  const { onDialogKeyDown, onBackdropMouseDown } = useModalFocus(dialogRef, pending, onClose)

  const changeQuantity = (value: string) => {
    setQuantity(value)
    setError('')
    if (intent.current !== null) {
      key.current = newBookingKey()
      intent.current = null
    }
  }
  const submit = async () => {
    if (inFlight.current) return
    if (!valid) {
      setError(`Ticket quantity must be a whole number between 1 and ${event.availableSeats}.`)
      return
    }
    // Retrying the same quantity reuses the key, so after a network failure with an unknown outcome
    // the server replays the original booking instead of creating a second one. A different
    // quantity is a new booking intent and gets a new key.
    if (intent.current !== count) {
      key.current = newBookingKey()
      intent.current = count
    }
    inFlight.current = true
    setPending(true)
    setError('')
    try {
      const booking = await request<BookingResponse>(`/api/events/${event.id}/book`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: JSON.stringify({ tickets: count }),
      })
      onConfirmed(booking)
      void Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: ['events'] }),
        queryClient.invalidateQueries({ queryKey: ['bookings'] }),
      ])
    } catch (cause) {
      setAmbiguous(cause instanceof ApiError && cause.status === 0)
      setError(cause instanceof Error ? cause.message : 'Could not complete booking.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <div className="booking-backdrop" role="presentation" onMouseDown={onBackdropMouseDown}>
    <div className="booking-dialog" role="dialog" aria-modal="true" aria-labelledby="booking-review-title"
      ref={dialogRef} tabIndex={-1} onKeyDown={onDialogKeyDown}>
      <span className="overline">YOUR TICKETS</span>
      <h2 id="booking-review-title">Review booking</h2>
      <p className="booking-event-name">{event.name}</p>
      <label className="booking-quantity">Ticket quantity
        <input autoFocus type="number" min="1" max={event.availableSeats} step="1" value={quantity}
          disabled={pending || ambiguous} onChange={changeEvent => changeQuantity(changeEvent.target.value)} />
      </label>
      <div className="booking-total"><span>Estimated total</span><strong>{valid ? formatPrice(event.ticketPrice * count) : '—'}</strong></div>
      <p className="booking-note">Final price and availability are confirmed by the server.</p>
      {error && <p className="catalog-validation" role="alert">{error}</p>}
      {ambiguous && <p className="booking-note">The server may have completed this booking. Retry this request with the same key to check its result.</p>}
      <div className="booking-actions">
        <button type="button" className="catalog-clear" disabled={pending} onClick={onClose}>Cancel</button>
        <button type="button" className="event-book-button" disabled={pending} onClick={() => void submit()}>
          {pending ? 'Confirming booking…' : ambiguous ? 'Retry booking' : 'Confirm booking'}
        </button>
      </div>
    </div>
  </div>
}

function BookingConfirmation({ booking }: { booking: BookingResponse }) {
  return <div className="booking-confirmation" role="status">
    <strong>Booking confirmed</strong>
    <span>Reference #{booking.id} · {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'} · {formatPrice(booking.totalPrice)}</span>
  </div>
}

function EventCard({ event, observedAt, onBook }: { event: EventSummary; observedAt: number; onBook: (event: EventSummary, trigger: HTMLButtonElement) => void }) {
  const soldOut = event.availableSeats === 0
  const started = Date.parse(event.startsAt) <= observedAt
  return <article className="event-card">
    <div className="event-cover">
      {event.coverImageUrl
        ? <img src={event.coverImageUrl} alt={event.name} loading="lazy" />
        : <span className="event-cover-fallback">No image available</span>}
    </div>
    <div className="event-card-body">
      <span className="event-category">{event.category}</span>
      <h2><Link to={`/events/${event.id}`} aria-label={`View details for ${event.name}`}>{event.name}</Link></h2>
      <p className="event-meta"><time dateTime={event.startsAt}>{formatIst(event.startsAt)}</time></p>
      <p className="event-meta">{event.venue}</p>
      <div className="event-card-footer">
        <div><strong>{formatPrice(event.ticketPrice)}</strong>
          <span className="event-seats">{availableSeatsLabel(event.availableSeats)}</span></div>
        <button type="button" className="event-book-button" disabled={soldOut || started} onClick={clickEvent => onBook(event, clickEvent.currentTarget)} aria-label={`Book tickets for ${event.name}`}
          title={soldOut ? 'Sold out' : started ? 'Event has started' : 'Book tickets'}>
          Book tickets
        </button>
      </div>
    </div>
  </article>
}

export function EventCatalogPage() {
  const { request } = useAuth()
  const [reviewEvent, setReviewEvent] = useState<EventSummary | null>(null)
  const reviewTrigger = useRef<HTMLButtonElement | null>(null)
  const [confirmation, setConfirmation] = useState<BookingResponse | null>(null)
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState('startsAt:asc')
  const [draft, setDraft] = useState<SearchFilters>(emptyFilters)
  const [applied, setApplied] = useState<SearchFilters>(emptyFilters)
  const [validation, setValidation] = useState('')
  const [customCategory, setCustomCategory] = useState('')
  const [sortBy, direction] = sort.split(':')
  const searching = Object.values(applied).some(Boolean)
  const change = (field: keyof SearchFilters, value: string) => {
    setDraft(current => ({ ...current, [field]: value }))
    if (field === 'category' && value !== CUSTOM_CATEGORY) setCustomCategory('')
    setValidation('')
  }
  const submit = (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault()
    const custom = draft.category === CUSTOM_CATEGORY
    if (custom && !customCategory.trim()) {
      setValidation('Enter a custom category to search for.')
      return
    }
    if (draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo) {
      setValidation('Start date must be on or before end date.')
      return
    }
    const minimum = draft.priceMin === '' ? null : Number(draft.priceMin)
    const maximum = draft.priceMax === '' ? null : Number(draft.priceMax)
    if ((minimum !== null && minimum < 0) || (maximum !== null && maximum < 0)) {
      setValidation('Prices must not be negative.')
      return
    }
    if (minimum !== null && maximum !== null && minimum > maximum) {
      setValidation('Minimum price must not exceed maximum price.')
      return
    }
    setValidation('')
    setPage(0)
    const filters = custom ? { ...draft, category: customCategory } : draft
    setApplied(Object.fromEntries(Object.entries(filters).map(([key, value]) => [key, value.trim()])) as SearchFilters)
  }
  const clear = () => {
    setDraft(emptyFilters)
    setCustomCategory('')
    setApplied(emptyFilters)
    setValidation('')
    setPage(0)
  }
  const catalog = useQuery({
    queryKey: ['events', searching ? 'search' : 'list', searching ? applied : null, page, sort],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), size: '20', sortBy, direction })
      if (searching) Object.entries(applied).forEach(([key, value]) => { if (value) params.set(key, value) })
      // Date filters mean Indian calendar days; without timeZone the API would use UTC days.
      if (searching && (applied.dateFrom || applied.dateTo)) params.set('timeZone', APP_TIME_ZONE)
      return request<EventPage>(`/api/events${searching ? '/search' : ''}?${params}`)
    },
  })

  return <section className="catalog-page">
    {confirmation && <BookingConfirmation booking={confirmation} />}
    {reviewEvent && <BookingReview event={reviewEvent} onClose={() => { setReviewEvent(null); reviewTrigger.current?.focus() }}
      onConfirmed={booking => { setReviewEvent(null); setConfirmation(booking) }} />}
    <div className="catalog-heading">
      <div><span className="overline">EXPLORE EVENTBOOK</span><h1>Upcoming events</h1>
        <p>Find your next moment, all in one place.</p></div>
      <div className="catalog-sort"><label htmlFor="catalog-sort">Sort events</label>
        <select id="catalog-sort" value={sort} onChange={event => { setSort(event.target.value); setPage(0) }}>
          {sortOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></div>
    </div>
    <form className="catalog-filters" onSubmit={submit} noValidate>
      <div className="catalog-filter-grid">
        <label>Search by name<input type="text" value={draft.name} onChange={event => change('name', event.target.value)} /></label>
        <label>Venue<input value={draft.venue} onChange={event => change('venue', event.target.value)} /></label>
        <label>Category<select value={draft.category} onChange={event => change('category', event.target.value)}>
          <option value="">All categories</option>
          {EVENT_CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}
          <option value={CUSTOM_CATEGORY}>Custom category…</option>
        </select></label>
        {draft.category === CUSTOM_CATEGORY && <label>Custom category<input value={customCategory}
          onChange={event => { setCustomCategory(event.target.value); setValidation('') }} /></label>}
        <label>From date (IST)<input type="date" value={draft.dateFrom} onChange={event => change('dateFrom', event.target.value)} /></label>
        <label>To date (IST)<input type="date" value={draft.dateTo} onChange={event => change('dateTo', event.target.value)} /></label>
        <label>Minimum price<input type="number" min="0" step="0.01" value={draft.priceMin} onChange={event => change('priceMin', event.target.value)} /></label>
        <label>Maximum price<input type="number" min="0" step="0.01" value={draft.priceMax} onChange={event => change('priceMax', event.target.value)} /></label>
      </div>
      {validation && <p className="catalog-validation" role="alert">{validation}</p>}
      <div className="catalog-filter-actions">
        <button type="submit" className="catalog-control">Search events</button>
        <button type="button" className="catalog-clear" onClick={clear}>Clear filters</button>
      </div>
    </form>
    {catalog.isPending && <p className="catalog-state" role="status">Loading events…</p>}
    {catalog.isError && <div className="catalog-state" role="alert">
      <p>{catalog.error instanceof Error ? catalog.error.message : 'Could not load events.'}</p>
      <button type="button" className="catalog-control" onClick={() => void catalog.refetch()}>Retry</button>
    </div>}
    {catalog.isSuccess && <>
      {catalog.data.content.length === 0
        ? <p className="catalog-state">{searching ? 'No events match your filters.' : 'No upcoming events right now.'}</p>
        : <div className="event-grid">{catalog.data.content.map(event => <EventCard key={event.id} event={event} observedAt={catalog.dataUpdatedAt} onBook={(selected, trigger) => { reviewTrigger.current = trigger; setConfirmation(null); setReviewEvent(selected) }} />)}</div>}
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

export function EventDetailPage() {
  const { id } = useParams()
  const { request } = useAuth()
  const [reviewEvent, setReviewEvent] = useState<EventSummary | null>(null)
  const reviewTrigger = useRef<HTMLButtonElement | null>(null)
  const [confirmation, setConfirmation] = useState<BookingResponse | null>(null)
  const details = useQuery({
    queryKey: ['events', 'detail', id],
    queryFn: () => request<EventSummary>(`/api/events/${id}`),
  })
  return <section className="event-detail-page">
    {confirmation && <BookingConfirmation booking={confirmation} />}
    {reviewEvent && <BookingReview event={reviewEvent} onClose={() => { setReviewEvent(null); reviewTrigger.current?.focus() }}
      onConfirmed={booking => { setReviewEvent(null); setConfirmation(booking) }} />}
    <Link className="event-back" to="/events">← Back to events</Link>
    {details.isPending && <p className="catalog-state" role="status">Loading event details…</p>}
    {details.isError && <div className="catalog-state" role="alert">
      <p>{details.error instanceof ApiError && details.error.status === 404
        ? 'Event not found.' : details.error instanceof Error ? details.error.message : 'Could not load event details.'}</p>
      {!(details.error instanceof ApiError && details.error.status === 404) &&
        <button type="button" className="catalog-control" onClick={() => void details.refetch()}>Retry</button>}
    </div>}
    {details.isSuccess && <article className="event-detail-card">
      <div className="event-detail-cover">{details.data.coverImageUrl
        ? <img src={details.data.coverImageUrl} alt={details.data.name} />
        : <span className="event-cover-fallback">No image available</span>}</div>
      <div className="event-detail-content">
        <span className="event-category">{details.data.category}</span>
        <h1>{details.data.name}</h1>
        <p className="event-meta"><time dateTime={details.data.startsAt}>{formatIst(details.data.startsAt)}</time></p>
        <p className="event-meta">{details.data.venue}</p>
        <strong className="event-detail-price">{formatPrice(details.data.ticketPrice)}</strong>
        <p className="event-seats">{availableSeatsLabel(details.data.availableSeats)}</p>
        <button type="button" className="event-book-button" disabled={details.data.availableSeats === 0 || Date.parse(details.data.startsAt) <= details.dataUpdatedAt}
          onClick={clickEvent => { reviewTrigger.current = clickEvent.currentTarget; setConfirmation(null); setReviewEvent(details.data) }}
          title={details.data.availableSeats === 0 ? 'Sold out'
            : Date.parse(details.data.startsAt) <= details.dataUpdatedAt ? 'Event has started' : 'Book tickets'}>
          Book tickets
        </button>
      </div>
    </article>}
  </section>
}
