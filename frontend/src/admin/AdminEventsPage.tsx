import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/auth-state'
import { ApiError } from '../api/client'
import { useModalFocus } from '../components/useModalFocus'
import { EVENT_CATEGORIES, isEventCategory } from '../events/categories'

type AdminEvent = {
  id: number; eventCode: string; name: string; venue: string; category: string; startsAt: string
  ticketPrice: number; currency: 'INR'; totalCapacity: number; availableSeats: number
  coverImageUrl: string | null; createdAt: string; updatedAt: string
}

type AdminEventPage = {
  content: AdminEvent[]; page: number; size: number; totalElements: number; totalPages: number
  hasNext: boolean; hasPrevious: boolean
}

type EventFormValues = {
  name: string; venue: string; category: string; startsAt: string
  ticketPrice: string; totalCapacity: string; coverImageUrl: string
}
type EventFormErrors = Partial<Record<keyof EventFormValues, string>>

const emptyForm: EventFormValues = {
  name: '', venue: '', category: '', startsAt: '', ticketPrice: '', totalCapacity: '', coverImageUrl: '',
}
const MAX_CAPACITY = 2147483647

const price = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount)
const date = (value: string) => `${new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(value))} UTC`
const toInstant = (local: string) => `${local}:00Z`
const toLocal = (instant: string) => new Date(instant).toISOString().slice(0, 16)

function validate(values: EventFormValues, withCapacity: boolean): EventFormErrors {
  const errors: EventFormErrors = {}
  const text = (key: keyof EventFormValues, label: string, max: number) => {
    const value = values[key].trim()
    if (!value) errors[key] = `${label} is required.`
    else if (value.length > max) errors[key] = `${label} must be at most ${max} characters.`
  }
  text('name', 'Event name', 200)
  text('venue', 'Venue', 200)
  text('category', 'Category', 80)
  if (!values.startsAt) errors.startsAt = 'Start time is required.'
  else if (!(Date.parse(toInstant(values.startsAt)) > Date.now())) errors.startsAt = 'Start time must be in the future.'
  const ticketPrice = values.ticketPrice.trim()
  if (!ticketPrice) errors.ticketPrice = 'Ticket price is required.'
  else if (!/^\d{1,10}(\.\d{1,2})?$/.test(ticketPrice)) errors.ticketPrice = 'Enter a non-negative price with at most two decimal places.'
  const capacity = values.totalCapacity.trim()
  if (withCapacity && !capacity) errors.totalCapacity = 'Capacity is required.'
  else if (withCapacity && (!/^\d+$/.test(capacity) || Number(capacity) < 1 || Number(capacity) > MAX_CAPACITY)) {
    errors.totalCapacity = `Capacity must be a whole number from 1 to ${MAX_CAPACITY}.`
  }
  if (values.coverImageUrl.trim().length > 2048) errors.coverImageUrl = 'Cover image URL must be at most 2048 characters.'
  return errors
}

function Field({ id, label, value, error, onChange, ...input }: {
  id: string; label: string; value: string; error?: string; onChange: (value: string) => void
  type?: string; inputMode?: 'decimal' | 'numeric' | 'url'; autoFocus?: boolean
}) {
  const inputId = `admin-event-${id}`
  return <div className="field">
    <label htmlFor={inputId}>{label}</label>
    <input id={inputId} value={value} onChange={change => onChange(change.target.value)}
      aria-invalid={error ? true : undefined} aria-describedby={error ? `${inputId}-error` : undefined} {...input} />
    {error && <span id={`${inputId}-error`} className="field-error">{error}</span>}
  </div>
}

function CategoryField({ value, legacy, error, onChange }: {
  value: string; legacy: string | null; error?: string; onChange: (value: string) => void
}) {
  const id = 'admin-event-category'
  return <div className="field">
    <label htmlFor={id}>Category</label>
    <select id={id} value={value} onChange={change => onChange(change.target.value)}
      aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}>
      <option value="">Select a category</option>
      {legacy && <option value={legacy}>{legacy} (current, not in the standard list)</option>}
      {EVENT_CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}
    </select>
    {error && <span id={`${id}-error`} className="field-error">{error}</span>}
  </div>
}

type FormMode = { kind: 'create' } | { kind: 'edit'; event: AdminEvent } | { kind: 'seats'; event: AdminEvent }
type EventFormMode = Exclude<FormMode, { kind: 'seats' }>

const initialValues = (mode: EventFormMode): EventFormValues => mode.kind === 'create' ? emptyForm : {
  name: mode.event.name, venue: mode.event.venue, category: mode.event.category,
  startsAt: toLocal(mode.event.startsAt), ticketPrice: mode.event.ticketPrice.toFixed(2), totalCapacity: '',
  coverImageUrl: mode.event.coverImageUrl ?? '',
}

function EventForm({ mode, onClose, onSaved }: { mode: EventFormMode; onClose: () => void; onSaved: (event: AdminEvent) => void }) {
  const { request } = useAuth()
  const [initial] = useState(() => initialValues(mode))
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<EventFormErrors>({})
  const [serverError, setServerError] = useState('')
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  const set = (key: keyof EventFormValues) => (value: string) => setValues(current => ({ ...current, [key]: value }))
  // An existing category outside the standard list stays selectable so saving never changes it silently.
  const legacyCategory = mode.kind === 'edit' && !isEventCategory(mode.event.category) ? mode.event.category : null

  const submit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault()
    if (inFlight.current) return
    const found = validate(values, mode.kind === 'create')
    setErrors(found)
    if (Object.keys(found).length) return
    inFlight.current = true
    setPending(true)
    setServerError('')
    try {
      const details = {
        name: values.name.trim(), venue: values.venue.trim(), category: values.category.trim(),
        startsAt: mode.kind === 'edit' && values.startsAt === initial.startsAt ? mode.event.startsAt : toInstant(values.startsAt),
        ticketPrice: Number(values.ticketPrice.trim()),
      }
      const saved = mode.kind === 'create'
        ? await request<AdminEvent>('/api/events', { method: 'POST', body: JSON.stringify({
          ...details, totalCapacity: Number(values.totalCapacity.trim()), coverImageUrl: values.coverImageUrl.trim() || null,
        }) })
        : await request<AdminEvent>(`/api/events/${mode.event.id}`, { method: 'PUT', body: JSON.stringify({
          // The code is not editable in the UI; the existing code is sent back so it is preserved.
          eventCode: mode.event.eventCode, ...details, coverImageUrl: values.coverImageUrl.trim() || null,
        }) })
      onSaved(saved)
    } catch (cause) {
      setServerError(cause instanceof Error ? cause.message : 'Could not save event.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <form className="admin-form" onSubmit={submit} noValidate aria-labelledby="admin-form-title">
    <h2 id="admin-form-title">{mode.kind === 'create' ? 'New event' : `Edit ${mode.event.eventCode}`}</h2>
    {mode.kind === 'create'
      ? <p className="form-hint">The event code is generated automatically on creation.</p>
      : <p className="form-hint">Event code <strong>{mode.event.eventCode}</strong></p>}
    {serverError && <p className="form-alert" role="alert">{serverError}</p>}
    <div className="admin-form-grid">
      <Field id="name" label="Event name" value={values.name} error={errors.name} onChange={set('name')} autoFocus />
      <Field id="venue" label="Venue" value={values.venue} error={errors.venue} onChange={set('venue')} />
      <CategoryField value={values.category} legacy={legacyCategory} error={errors.category} onChange={set('category')} />
      <Field id="startsAt" label="Starts at (UTC)" type="datetime-local" value={values.startsAt} error={errors.startsAt} onChange={set('startsAt')} />
      <Field id="ticketPrice" label="Ticket price (INR)" inputMode="decimal" value={values.ticketPrice} error={errors.ticketPrice} onChange={set('ticketPrice')} />
      {mode.kind === 'create' && <Field id="totalCapacity" label="Initial capacity" inputMode="numeric" value={values.totalCapacity} error={errors.totalCapacity} onChange={set('totalCapacity')} />}
      <Field id="coverImageUrl" label="Cover image URL (optional)" inputMode="url" value={values.coverImageUrl} error={errors.coverImageUrl} onChange={set('coverImageUrl')} />
    </div>
    <div className="booking-actions">
      <button type="button" className="catalog-clear" onClick={onClose}>Cancel</button>
      <button type="submit" className="event-book-button" disabled={pending}>{mode.kind === 'create' ? (pending ? 'Creating…' : 'Create event') : (pending ? 'Saving…' : 'Save changes')}</button>
    </div>
  </form>
}

function AddSeatsForm({ event, onClose, onAdded }: {
  event: AdminEvent; onClose: () => void; onAdded: (event: AdminEvent, seats: number) => void
}) {
  const { request } = useAuth()
  const [seats, setSeats] = useState('')
  const [error, setError] = useState('')
  const [serverError, setServerError] = useState('')
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)

  const submit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault()
    if (inFlight.current) return
    const value = seats.trim()
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > MAX_CAPACITY) {
      setError(`Enter a whole number of seats from 1 to ${MAX_CAPACITY}.`)
      return
    }
    setError('')
    inFlight.current = true
    setPending(true)
    setServerError('')
    try {
      const updated = await request<AdminEvent>(`/api/events/${event.id}/add-seats`, {
        method: 'POST', body: JSON.stringify({ seats: Number(value) }),
      })
      onAdded(updated, Number(value))
    } catch (cause) {
      setServerError(cause instanceof Error ? cause.message : 'Could not add seats.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <form className="admin-form" onSubmit={submit} noValidate aria-labelledby="admin-seats-title">
    <h2 id="admin-seats-title">Add seats to {event.eventCode}</h2>
    <p className="form-hint">Currently {event.availableSeats} of {event.totalCapacity} seats available.</p>
    {serverError && <p className="form-alert" role="alert">{serverError}</p>}
    <Field id="admin-seats" label="Seats to add" inputMode="numeric" value={seats} error={error} onChange={setSeats} autoFocus />
    <div className="booking-actions">
      <button type="button" className="catalog-clear" onClick={onClose}>Cancel</button>
      <button type="submit" className="event-book-button" disabled={pending}>{pending ? 'Adding…' : 'Add seats'}</button>
    </div>
  </form>
}

function DeleteEventDialog({ event, onClose, onDeleted }: {
  event: AdminEvent; onClose: () => void; onDeleted: () => void
}) {
  const { request } = useAuth()
  const [pending, setPending] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const dialogRef = useRef<HTMLDivElement>(null)

  const { onDialogKeyDown, onBackdropMouseDown } = useModalFocus(dialogRef, pending, onClose)

  const confirm = async () => {
    if (inFlight.current || conflict) return
    inFlight.current = true
    setPending(true)
    setError('')
    try {
      await request<void>(`/api/events/${event.id}`, { method: 'DELETE' })
      onDeleted()
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) setConflict(true)
      setError(cause instanceof Error ? cause.message : 'Could not delete event.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <div className="booking-backdrop" role="presentation" onMouseDown={onBackdropMouseDown}>
    <div className="booking-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-event-title"
      ref={dialogRef} tabIndex={-1} onKeyDown={onDialogKeyDown}>
      <span className="overline">REVIEW YOUR DECISION</span>
      <h2 id="delete-event-title">Delete event</h2>
      <p className="booking-event-name">{event.name} · {event.eventCode}</p>
      <p>Customers will no longer see this event.</p>
      {error && <p className="catalog-validation" role="alert">{error}</p>}
      <div className="booking-actions">
        <button autoFocus type="button" className="catalog-clear" disabled={pending} onClick={onClose}>Keep event</button>
        <button type="button" className="event-book-button" disabled={pending || conflict}
          onClick={() => void confirm()}>{pending ? 'Deleting…' : 'Confirm deletion'}</button>
      </div>
    </div>
  </div>
}

export function AdminEventsPage() {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(0)
  const [form, setForm] = useState<FormMode | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const newButton = useRef<HTMLButtonElement>(null)
  const formTrigger = useRef<HTMLButtonElement | null>(null)
  const [deleting, setDeleting] = useState<AdminEvent | null>(null)
  const deleteTrigger = useRef<HTMLButtonElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const events = useQuery({ queryKey: ['events', 'admin', page],
    queryFn: () => request<AdminEventPage>(`/api/events?page=${page}&size=20&sortBy=startsAt&direction=asc`) })

  const openForm = (mode: FormMode, trigger: HTMLButtonElement) => { formTrigger.current = trigger; setForm(mode) }
  const closeForm = () => { setForm(null); formTrigger.current?.focus() }
  const saved = (event: AdminEvent) => {
    const verb = form?.kind === 'edit' ? 'updated' : 'created'
    closeForm()
    setAnnouncement(`Event ${event.eventCode} ${verb}.`)
    void queryClient.invalidateQueries({ queryKey: ['events'] })
  }
  const closeDeletion = () => { setDeleting(null); deleteTrigger.current?.focus() }
  const deleted = (event: AdminEvent) => {
    setDeleting(null)
    setAnnouncement(`Event ${event.eventCode} deleted.`)
    void queryClient.invalidateQueries({ queryKey: ['events'] })
    heading.current?.focus()
  }
  const seatsAdded = (event: AdminEvent, seats: number) => {
    closeForm()
    setAnnouncement(`Added ${seats} ${seats === 1 ? 'seat' : 'seats'} to ${event.eventCode}. Now ${event.availableSeats} of ${event.totalCapacity} seats available.`)
    void queryClient.invalidateQueries({ queryKey: ['events'] })
  }

  return <section className="admin-page">
    {deleting && <DeleteEventDialog event={deleting} onClose={closeDeletion} onDeleted={() => deleted(deleting)} />}
    <div aria-live="polite">{announcement && <p className="booking-confirmation">{announcement}</p>}</div>
    <div className="admin-heading">
      <div><span className="overline">ADMIN WORKSPACE</span><h1 ref={heading} tabIndex={-1}>Event management</h1>
        <p>Create and maintain the upcoming events customers can book.</p></div>
      <button ref={newButton} type="button" className="event-book-button" onClick={click => openForm({ kind: 'create' }, click.currentTarget)}>New event</button>
    </div>
    {form?.kind === 'seats' && <AddSeatsForm key={`seats-${form.event.id}`} event={form.event} onClose={closeForm} onAdded={seatsAdded} />}
    {form && form.kind !== 'seats' && <EventForm key={form.kind === 'edit' ? `edit-${form.event.id}` : 'create'} mode={form} onClose={closeForm} onSaved={saved} />}
    {events.isPending && <p className="catalog-state" role="status">Loading events…</p>}
    {events.isError && <div className="catalog-state" role="alert">
      <p>{events.error instanceof Error ? events.error.message : 'Could not load events.'}</p>
      <button type="button" className="catalog-control" onClick={() => void events.refetch()}>Retry</button>
    </div>}
    {events.isSuccess && (events.data.content.length === 0
      ? <p className="catalog-state">No upcoming events. Create one to open bookings.</p>
      : <>
        <div className="admin-list">{events.data.content.map(event =>
          <article key={event.id} className="admin-event" aria-label={`${event.eventCode} ${event.name}`}>
            <div className="admin-event-main"><span className="event-category">{event.eventCode}</span>
              <h2>{event.name}</h2>
              <p className="event-meta">{event.venue} · {date(event.startsAt)}</p></div>
            <div className="admin-event-facts"><strong>{price(event.ticketPrice)}</strong>
              <span>{event.availableSeats} of {event.totalCapacity} seats available</span>
              <button type="button" className="catalog-control" aria-label={`Edit ${event.eventCode}`}
                onClick={click => openForm({ kind: 'edit', event }, click.currentTarget)}>Edit</button>
              <button type="button" className="catalog-control" aria-label={`Add seats to ${event.eventCode}`}
                onClick={click => openForm({ kind: 'seats', event }, click.currentTarget)}>Add seats</button>
              <button type="button" className="catalog-control" aria-label={`Delete ${event.eventCode}`}
                onClick={click => { deleteTrigger.current = click.currentTarget; setDeleting(event) }}>Delete</button></div>
          </article>)}</div>
        <div className="catalog-pagination">
          <button type="button" className="catalog-control" disabled={!events.data.hasPrevious} onClick={() => setPage(page - 1)}>Previous page</button>
          <span>Page {events.data.page + 1} of {Math.max(events.data.totalPages, 1)}</span>
          <button type="button" className="catalog-control" disabled={!events.data.hasNext} onClick={() => setPage(page + 1)}>Next page</button>
        </div>
      </>)}
  </section>
}
