import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { Query } from '../api/services'
import { useInspection } from '../hooks/useInspection'

const levels = ['Emergency', 'Alert', 'Critical', 'Error', 'Warning']

function EventList({ query, formatTime }: { query: Query; formatTime?: (at: number) => string }) {
  const { result, error } = useInspection(query)
  if (error) return <p role="alert">{error}</p>
  if (!result) return <p role="status">Loading events…</p>
  const events = result.entries.filter(entry => entry.priority <= 4)
  return (
    <div className="related-events">
      {result.limited && <p role="alert">Limited access. Results may be incomplete.</p>}
      {result.truncated && <p>Only the latest 200 events were checked.</p>}
      {!events.length && <p>No warnings or errors in the accessible events.</p>}
      <ul>
        {events.map((event, index) => (
          <li key={index}>
            <time>{formatTime ? formatTime(event.at) : new Date(event.at).toLocaleString()}</time>
            <strong className="danger">{levels[event.priority]}</strong>
            {!query.service && <span>{event.service}</span>}
            <span>{event.summary}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function RelatedEvents(props: { service: string } | { alertAt: number; formatTime: (at: number) => string }) {
  const [query, setQuery] = useState<Query | null>(null)
  function toggle() {
    if (query) return setQuery(null)
    if ('service' in props) {
      const end = Date.now()
      setQuery({ service: props.service, start: end - 3600000, end })
    } else {
      setQuery({ start: props.alertAt - 300000, end: props.alertAt + 300000 })
    }
  }
  return (
    <div className="event-details">
      <button onClick={toggle} aria-expanded={!!query}>
        <ChevronRight size={15} aria-hidden />
        {'service' in props ? 'Warnings & errors · Last hour' : 'Nearby warnings & errors · ±5 min'}
      </button>
      {query && <EventList query={query} formatTime={'service' in props ? undefined : props.formatTime} />}
    </div>
  )
}
