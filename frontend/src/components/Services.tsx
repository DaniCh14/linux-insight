import { useState } from 'react'
import { ArrowDown, ArrowUp, RefreshCw, FileText, Play, Square, RotateCw } from 'lucide-react'
import { control, messages, type Query, type Action, type Unit, type Result } from '../api/services'
import { useInspection } from '../hooks/useInspection'
import '../styles/services.css'

const levels = ['Emergency', 'Alert', 'Critical', 'Error', 'Warning', 'Notice', 'Info', 'Debug']
const actions = [
  ['start', 'Start', Play],
  ['stop', 'Stop', Square],
  ['restart', 'Restart', RotateCw],
] as const
const columns = ['name', 'state', 'startup', 'description'] as const
const hour = 3600000
function recent(duration = hour): Query {
  const end = Date.now()
  return { start: end - duration, end }
}
function local(at: number) {
  const date = new Date(at)
  return new Date(at - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
}

function JournalFilters({ query, apply }: { query: Query; apply: (value: Query) => void }) {
  const [custom, setCustom] = useState(query.end - query.start !== hour)
  const [error, setError] = useState('')
  return (
    <form
      className="toolbar"
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const range = custom
          ? {
              start: Date.parse(String(data.get('start'))),
              end: Date.parse(String(data.get('end'))),
            }
          : recent(Number(data.get('range')))
        if (!(range.end > range.start && range.end - range.start <= 24 * hour)) {
          setError('Select a positive interval up to 24 hours.')
          return
        }
        setError('')
        const name = String(data.get('service')).trim()
        apply({
          ...range,
          service: name || undefined,
          priority: data.get('level') ? Number(data.get('level')) : undefined,
        })
      }}
    >
      <label>
        Time range
        <select
          name="range"
          defaultValue={custom ? 'custom' : hour}
          onChange={(event) => setCustom(event.target.value === 'custom')}
        >
          <option value={hour / 4}>Last 15 minutes</option>
          <option value={hour}>Last hour</option>
          <option value={24 * hour}>Last 24 hours</option>
          <option value="custom">Custom range</option>
        </select>
      </label>
      {custom && (
        <>
          <label>
            From
            <input
              type="datetime-local"
              step="1"
              name="start"
              required
              defaultValue={local(query.start)}
            />
          </label>
          <label>
            To
            <input
              type="datetime-local"
              step="1"
              name="end"
              required
              defaultValue={local(query.end)}
            />
          </label>
        </>
      )}
      <label>
        Service
        <input
          name="service"
          placeholder="All services"
          maxLength={255}
          defaultValue={query.service}
        />
      </label>
      <label>
        Priority
        <select name="level" defaultValue={query.priority ?? ''}>
          <option value="">All levels</option>
          {levels.map((level, i) => (
            <option key={level} value={i}>
              {level}
            </option>
          ))}
        </select>
      </label>
      <button type="submit">Apply filters</button>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}

function Events({ entries, search }: { entries: Result['entries']; search: string }) {
  const rows = entries.filter((row) =>
    (row.service + ' ' + row.summary).toLowerCase().includes(search),
  )
  if (!rows.length) return <p>No matching events in the accessible results.</p>
  return (
    <div className="unit-table">
      <table>
        <thead>
          <tr>
            <th>Local time</th>
            <th>Priority</th>
            <th>Service</th>
            <th>Summary</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((entry, i) => (
            <tr key={i}>
              <td>{new Date(entry.at).toLocaleString()}</td>
              <td className={entry.priority <= 4 ? 'danger' : ''}>{levels[entry.priority]}</td>
              <td>{entry.service}</td>
              <td>{entry.summary}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

type Controls = {
  logs: (name: string) => void
  run: (name: string, action: Action) => void
  disabled: boolean
}
function Units({
  units,
  search,
  logs,
  run,
  disabled,
}: Controls & { units: Unit[]; search: string }) {
  const [state, setState] = useState('')
  const [selected, select] = useState('')
  const [sort, setSort] = useState<{ field: (typeof columns)[number]; ascending: boolean }>()
  const rows = units.filter(
    (u) =>
      (!state || state === u.state) &&
      (u.name + ' ' + u.description).toLowerCase().includes(search),
  )
  if (sort)
    rows.sort((a, b) => a[sort.field].localeCompare(b[sort.field]) * (sort.ascending ? 1 : -1))
  const unit = rows.find((u) => u.name === selected)
  const states = Array.from(new Set(['active', 'inactive', 'failed', ...units.map((u) => u.state)]))
  return (
    <>
      <div className="unit-counts">
        {['', ...states].map((value) => (
          <button key={value} aria-pressed={state === value} onClick={() => setState(value)}>
            {value || 'All'}{' '}
            <strong>{value ? units.filter((u) => u.state === value).length : units.length}</strong>
          </button>
        ))}
      </div>
      {unit && (
        <section className="unit-detail">
          <h2>{unit.name}</h2>
          <p>
            {unit.description} · {unit.state} ({unit.sub}) · {unit.startup}
          </p>
          <div className="unit-actions">
            <button onClick={() => logs(unit.name)}>
              <FileText size={15} />
              View logs
            </button>
            {unit.control ? (
              actions.map(([action, label, Icon]) => (
                <button
                  key={action}
                  disabled={
                    disabled ||
                    (action === 'start' && unit.state === 'active') ||
                    (action === 'stop' && ['inactive', 'unloaded'].includes(unit.state))
                  }
                  onClick={() => run(unit.name, action)}
                >
                  <Icon size={15} />
                  {label}
                </button>
              ))
            ) : (
              <span>Read only</span>
            )}
          </div>
        </section>
      )}
      {rows.length === 0 ? (
        <p>No matching services.</p>
      ) : (
        <div className="unit-table">
          <table>
            <thead>
              <tr>
                {columns.map((field) => (
                  <th
                    key={field}
                    aria-sort={
                      sort?.field === field ? (sort.ascending ? 'ascending' : 'descending') : 'none'
                    }
                  >
                    <button
                      onClick={() =>
                        setSort({ field, ascending: sort?.field !== field || !sort.ascending })
                      }
                    >
                      {field}
                      {sort?.field === field && (sort.ascending ? <ArrowUp /> : <ArrowDown />)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.name} data-selected={selected === u.name}>
                  <td>
                    <button
                      aria-pressed={selected === u.name}
                      onClick={() => select(selected === u.name ? '' : u.name)}
                    >
                      {u.name}
                    </button>
                  </td>
                  <td
                    className={
                      u.state === 'failed' ? 'danger' : u.state === 'active' ? 'running' : ''
                    }
                  >
                    {u.state}
                  </td>
                  <td>{u.startup}</td>
                  <td>{u.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function Results({
  query,
  search,
  ...controls
}: Controls & { query: Query | null; search: string }) {
  const { result, error } = useInspection(query)
  if (error) return <p role="alert">{error}</p>
  if (!result) return <p role="status">Loading {query ? 'journal' : 'services'}…</p>
  return (
    <>
      {result.limited && (
        <p role="alert">Limited access or source warning. Results may be incomplete.</p>
      )}
      {result.truncated && (
        <p role="status">
          Result limit reached. Showing {query ? 'the newest 200 events' : '2,000 services'}.
        </p>
      )}
      {query ? (
        <Events entries={result.entries} search={search} />
      ) : (
        <Units units={result.units} search={search} {...controls} />
      )}
    </>
  )
}

export function Services({ alertAt, online }: { alertAt?: number; online: boolean }) {
  const [query, setQuery] = useState<Query | null>(() =>
    alertAt ? { start: alertAt - 300000, end: alertAt + 300000 } : null,
  )
  const [version, refresh] = useState(0)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  function open(value: Query | null) {
    setSearch('')
    setQuery(value)
    refresh((n) => n + 1)
  }
  async function run(name: string, action: Action) {
    if (
      busy ||
      !online ||
      !window.confirm(
        action.toUpperCase() +
          ' ' +
          name +
          '?\nThis may disconnect devices or interrupt print jobs. Linux may ask for authentication.',
      )
    )
      return
    setBusy(true)
    setNotice('Waiting for system authorization and completion…')
    try {
      const data = await control(name, action)
      setNotice(name + ' · ' + action + ' · ' + messages[data.status])
    } catch {
      setNotice('Outcome unknown. Check the current service state before retrying.')
    } finally {
      setBusy(false)
      refresh((n) => n + 1)
    }
  }
  return (
    <section className="card service-page">
      <div className="toolbar">
        <div className="filters">
          <button aria-pressed={!query} onClick={() => query && open(null)}>
            Services
          </button>
          <button aria-pressed={!!query} onClick={() => !query && open(recent())}>
            Logs
          </button>
        </div>
        {!query && (
          <button disabled={busy} onClick={() => refresh((n) => n + 1)}>
            <RefreshCw size={15} />
            Reload services
          </button>
        )}
      </div>
      {query ? (
        <>
          <JournalFilters query={query} apply={open} />
          <p>
            {new Date(query.start).toLocaleString()} – {new Date(query.end).toLocaleString()} ·
            Local time · Private message text hidden
          </p>
        </>
      ) : (
        <p>Select a service to view details. Only Bluetooth and CUPS support manual controls.</p>
      )}
      <input
        type="search"
        aria-label="Search results"
        placeholder={
          query ? 'Search event summaries or services' : 'Search services or descriptions'
        }
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {notice && <p role="status">{notice}</p>}
      {!online && (
        <p role="alert">Live connection unavailable. Results may be stale. Controls disabled.</p>
      )}
      <Results
        key={String(online) + '-' + version}
        query={query}
        search={search.trim().toLowerCase()}
        logs={(name) => open({ ...recent(), service: name })}
        disabled={busy || !online}
        run={run}
      />
    </section>
  )
}
