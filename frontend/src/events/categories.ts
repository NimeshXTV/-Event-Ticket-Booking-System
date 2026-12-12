// The single list of event categories offered when creating, editing and discovering events.
// The backend accepts any category of up to 80 characters, so events created before this list
// existed may carry other values; forms keep those unchanged unless one of these is chosen.
export const EVENT_CATEGORIES = [
  'Music', 'Technology', 'Sports', 'Comedy', 'Arts & Culture',
  'Business', 'Education', 'Food & Drink', 'Gaming', 'Other',
] as const

export const isEventCategory = (value: string) => (EVENT_CATEGORIES as readonly string[]).includes(value)
