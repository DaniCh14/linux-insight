import { useState } from 'react'
import { ArrowDown, ArrowUp, RefreshCw, Play, Square, RotateCw } from 'lucide-react'
import { control, messages, type Action, type Unit } from '../api/services'
import { useInspection } from '../hooks/useInspection'
import { RelatedEvents } from './RelatedEvents'
import '../styles/services.css'

const actions = [
  ['start', 'Start', Play],
  ['stop', 'Stop', Square],
  ['restart', 'Restart', RotateCw],
] as const
const columns = ['name', 'state', 'startup', 'description'] as const
type Controls = {
  run: (name: string, action: Action) => void
  disabled: boolean
}
function Units({
  units,
  search,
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
          <RelatedEvents key={unit.name} service={unit.name} />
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

function Results({ search, ...controls }: Controls & { search: string }) {
  const { result, error } = useInspection(null)
  if (error) return <p role="alert">{error}</p>
  if (!result) return <p role="status">Loading services…</p>
  return (
    <>
      {result.limited && (
        <p role="alert">Limited access or source warning. Results may be incomplete.</p>
      )}
      {result.truncated && <p role="status">Result limit reached. Showing 2,000 services.</p>}
      <Units units={result.units} search={search} {...controls} />
    </>
  )
}

export function Services({ online }: { online: boolean }) {
  const [version, refresh] = useState(0)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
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
        <button disabled={busy} onClick={() => refresh((n) => n + 1)}>
          <RefreshCw size={15} />
          Reload services
        </button>
        <p>Select a service to view details. Only Bluetooth and CUPS support manual controls.</p>
      </div>
      <input
        type="search"
        aria-label="Search services"
        placeholder="Search services or descriptions"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {notice && <p role="status">{notice}</p>}
      {!online && (
        <p role="alert">Live connection unavailable. Results may be stale. Controls disabled.</p>
      )}
      <Results
        key={String(online) + '-' + version}
        search={search.trim().toLowerCase()}
        disabled={busy || !online}
        run={run}
      />
    </section>
  )
}
