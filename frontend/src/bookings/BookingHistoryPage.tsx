import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/auth-state'
import { ApiError } from '../api/client'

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

type CancellationResponse = {
  id: number; userId: number; eventId: number; tickets: number; unitPrice: number;
  totalPrice: number; currency: 'INR'; status: 'CANCELLED';
  bookedAt: string; cancelledAt: string
}

function CancellationDialog({ item, onClose, onCancelled }: {
  item: BookingHistoryItem; onClose: () => void; onCancelled: () => void
}) {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => { if (pending) dialogRef.current?.focus() }, [pending])

  const handleKeyDown = (keyEvent: KeyboardEvent<HTMLDivElement>) => {
    if (keyEvent.key === 'Escape' && !pending) onClose()
    if (keyEvent.key !== 'Tab') return
    if (pending) {
      keyEvent.preventDefault()
      dialogRef.current?.focus()
    } else if (keyEvent.shiftKey && document.activeElement === keepRef.current) {
      keyEvent.preventDefault()
      confirmRef.current?.focus()
    } else if (!keyEvent.shiftKey && document.activeElement === confirmRef.current) {
      keyEvent.preventDefault()
      keepRef.current?.focus()
    }
  }

  const confirm = async () => {
    if (inFlight.current || uncertain || conflict) return
    inFlight.current = true
    setPending(true)
    setError('')
    try {
      await request<CancellationResponse>(`/api/bookings/${item.id}/cancel`, { method: 'POST' })
      onCancelled()
      void Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: ['bookings'] }),
        queryClient.invalidateQueries({ queryKey: ['events'] }),
      ])
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 0) {
        setUncertain(true)
        setError('The cancellation may have completed. Check your booking history before taking another action.')
      } else {
        if (cause instanceof ApiError && cause.status === 409) {
          setConflict(true)
          void queryClient.invalidateQueries({ queryKey: ['bookings'] })
        }
        setError(cause instanceof Error ? cause.message : 'Could not cancel booking.')
      }
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <div className="booking-backdrop" role="presentation">
    <div className="booking-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-title"
      ref={dialogRef} tabIndex={-1} onKeyDown={handleKeyDown}>
      <span className="overline">REVIEW YOUR DECISION</span>
      <h2 id="cancel-title">Cancel booking</h2>
      <p className="booking-event-name">{item.event.name} · Reference #{item.id}</p>
      <p>Cancel {item.tickets} {item.tickets === 1 ? 'ticket' : 'tickets'}? Your original booking will remain in My Bookings.</p>
      {error && <p className="catalog-validation" role="alert">{error}</p>}
      <div className="booking-actions">
        <button ref={keepRef} autoFocus type="button" className="catalog-clear" disabled={pending} onClick={onClose}>Keep booking</button>
        <button ref={confirmRef} type="button" className="event-book-button" disabled={pending || uncertain || conflict}
          onClick={() => void confirm()}>{pending ? 'Cancelling…' : 'Confirm cancellation'}</button>
      </div>
    </div>
  </div>
}

const bookingTitleId = (id: number) => `booking-title-${id}`
const focusBookingTitle = (id: number) => document.getElementById(bookingTitleId(id))?.focus()

export function BookingHistoryPage() {
  const { request } = useAuth()
  const [selected, setSelected] = useState<BookingHistoryItem | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const history = useQuery({ queryKey: ['bookings', 'me'],
    queryFn: () => request<BookingHistoryItem[]>('/api/bookings/me') })
  const [announcement, setAnnouncement] = useState('')
  const dismiss = () => {
    setSelected(null)
    if (trigger.current?.isConnected) trigger.current.focus()
    else if (selected) focusBookingTitle(selected.id)
  }
  const cancelled = (item: BookingHistoryItem) => {
    setSelected(null)
    setAnnouncement(`Booking #${item.id} has been cancelled.`)
    focusBookingTitle(item.id)
  }

  return <section className="history-page">
    {selected && <CancellationDialog item={selected} onClose={dismiss} onCancelled={() => cancelled(selected)} />}
    <div aria-live="polite">{announcement && <p className="booking-confirmation">{announcement}</p>}</div>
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
            <h2 id={bookingTitleId(item.id)} tabIndex={-1}>{item.event.name}</h2></div>
            <span className={`history-status ${item.status === 'CANCELLED' ? 'history-status-cancelled' : ''}`}>{item.status === 'CANCELLED' ? 'Cancelled' : 'Confirmed'}</span></div>
          <p className="event-meta">{item.event.venue} · {date(item.event.startsAt)}</p>
          <div className="history-facts"><span>Reference #{item.id}</span>
            <span>{item.tickets} {item.tickets === 1 ? 'ticket' : 'tickets'}</span>
            <span>Unit price {price(item.unitPrice)}</span>
            <strong>Total {price(item.totalPrice)}</strong></div>
          <p className="history-date">Booked {date(item.bookedAt)}</p>
          {item.cancelledAt && <p className="history-date">Cancelled {date(item.cancelledAt)}</p>}
          {item.status === 'CONFIRMED' && Date.parse(item.event.startsAt) > history.dataUpdatedAt &&
            <button type="button" className="history-cancel" aria-label={`Cancel booking #${item.id}`}
              onClick={clickEvent => { trigger.current = clickEvent.currentTarget; setSelected(item) }}>Cancel booking</button>}
        </div>
      </article>)}</div>)}
  </section>
}
