import { useState } from 'react'
import { coverCandidates } from '../events/coverImages'

type Props = { imageUrl: string | null; category: string; eventName: string; lazy?: boolean }

/**
 * Event cover with fallbacks: each candidate image is tried once and a load error moves to the next,
 * ending with a text placeholder, so a broken image can never loop or hide the event.
 */
export function EventCover({ imageUrl, category, eventName, lazy = false }: Props) {
  const candidates = coverCandidates(imageUrl, category)
  const key = candidates.join('|')
  const [failed, setFailed] = useState({ key, count: 0 })
  const attempt = failed.key === key ? failed.count : 0
  const src = candidates[attempt]
  if (!src) return <span className="event-cover-fallback">No image available</span>
  // The administrator's own image is described by the event name; default photographs are decorative.
  const isCustom = attempt === 0 && Boolean(imageUrl?.trim())
  return <img src={src} alt={isCustom ? eventName : ''} width={1200} height={800}
    loading={lazy ? 'lazy' : undefined} onError={() => setFailed({ key, count: attempt + 1 })} />
}
