import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../auth/auth-state'

export type BookingHistoryItem = {
  id: number
  event: { id: number; eventCode: string; name: string; venue: string; category: string;
    startsAt: string; coverImageUrl: string | null }
  tickets: number
  unitPrice: number
  totalPrice: number
  currency: 'INR'
  status: 'CONFIRMED' | 'CANCELLED'
  bookedAt: string
  cancelledAt: string | null
}

const price = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
}).format(amount)

const date = (value: string) => `${new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(value))} UTC`

export function BookingHistoryPage() {
  const { request } = useAuth()
  const history = useQuery({ queryKey: ['bookings', 'me'],
    queryFn: () => request<BookingHistoryItem[]>('/api/bookings/me') })

  return <section className="history-page">
    <div className="history-heading"><span className="overline">YOUR EVENTBOOK JOURNEY</span>
      <h1>My Bookings</h1><p>Your bookings and the moments behind them.</p></div>
    {history.isPending && <p className="catalog-state" role="status">Loading bookings…</p>}
    {history.isError && <div className="catalog-state" role="alert">
      <p>{history.error instanceof Error ? history.error.message : 'Could not load bookings.'}</p>
      <button type="button" className="catalog-control" onClick={() => void history.refetch()}>Retry</button>
    </div>}
    {history.isSuccess && (history.data.length === 0
      ? <p className="catalog-state">No bookings yet. Explore upcoming events to find your next experience.</p>
      : <div className="history-list">{history.data.map(item => <article className="history-card" key={item.id}>
        <div className="history-cover">{item.event.coverImageUrl
          ? <img src={item.event.coverImageUrl} alt={item.event.name} loading="lazy" />
          : <span className="event-cover-fallback">No image available</span>}</div>
        <div className="history-content">
          <div className="history-title-row"><div><span className="event-category">{item.event.category}</span>
            <h2>{item.event.name}</h2></div>
            <span className={`history-status ${item.status === 'CANCELLED' ? 'history-status-cancelled' : ''}`}>{item.status === 'CANCELLED' ? 'Cancelled' : 'Confirmed'}</span></div>
          <p className="event-meta">{item.event.venue} · {date(item.event.startsAt)}</p>
          <div className="history-facts"><span>Reference #{item.id}</span>
            <span>{item.tickets} {item.tickets === 1 ? 'ticket' : 'tickets'}</span>
            <span>Unit price {price(item.unitPrice)}</span>
            <strong>Total {price(item.totalPrice)}</strong></div>
          <p className="history-date">Booked {date(item.bookedAt)}</p>
          {item.cancelledAt && <p className="history-date">Cancelled {date(item.cancelledAt)}</p>}
        </div>
      </article>)}</div>)}
  </section>
}
