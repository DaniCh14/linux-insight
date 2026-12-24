import { useState, useRef, useEffect } from 'react'
import {
  ArrowDown,
  ArrowUp,
  RefreshCw,
  Play,
  Square,
  RotateCw,
  Bluetooth,
  Printer,
  Radio,
  Network,
  Wifi,
  Server,
  Shield,
  HardDrive,
  Clock,
  ChevronRight,
  Info,
  Search,
  X,
} from 'lucide-react'
import { control, messages, type Action, type Unit } from '../api/services'
import { useInspection } from '../hooks/useInspection'
import { bytes } from './Metrics'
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
function serviceIcon(name: string) {
  if (/bluetooth/i.test(name)) return Bluetooth
  if (/cups|print/i.test(name)) return Printer
  if (/modem/i.test(name)) return Radio
  if (/wifi|wireless|wait-online|wpa/i.test(name)) return Wifi
  if (/network|dns|resolved/i.test(name)) return Network
  if (/auth|security|firewall|polkit/i.test(name)) return Shield
  if (/disk|mount|storage/i.test(name)) return HardDrive
  if (/time|cron/i.test(name)) return Clock
  return Server
}

function StateBadge({ state }: { state: string }) {
  return (
    <span className="unit-state" data-state={state}>
      {state}
    </span>
  )
}

function Drawer({ unit, close, run, disabled }: Controls & { unit: Unit; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [version, refresh] = useState(0)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className="service-drawer"
      ref={ref}
      aria-labelledby="unit-name"
      onCancel={close}
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          event.clientX < event.currentTarget.getBoundingClientRect().left
        )
          close()
      }}
    >
      <div className="drawer-tools">
        <button
          aria-label="Refresh details"
          title="Refresh details"
          onClick={() => refresh((n) => n + 1)}
        >
          <RefreshCw size={16} />
        </button>
        <button aria-label="Close details" onClick={close}>
          <X size={20} />
        </button>
      </div>
      <UnitDetails key={version} unit={unit} run={run} disabled={disabled} />
    </dialog>
  )
}

function serviceUptime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h'
  if (hours) return hours + 'h ' + (minutes % 60) + 'm'
  if (minutes) return minutes + 'm ' + (seconds % 60) + 's'
  return seconds + ' s'
}

function UnitDetails({ unit, run, disabled }: Controls & { unit: Unit }) {
  const { result, error } = useInspection(unit.name)
  const detail = result?.detail
  const state = detail?.state ?? unit.state
  const runtime = detail?.uptime_seconds
  const loading = !result && !error
  const missing = loading ? '…' : '—'
  return (
    <>
      <div className="drawer-heading">
        <div>
          <StateBadge state={state} />
          <span className="startup">{detail?.startup ?? unit.startup}</span>
        </div>
        <h2 id="unit-name">{unit.name}</h2>
        <p>{unit.description}</p>
      </div>
      <div className="drawer-body">
        <h3>Runtime telemetry</h3>
        {loading && <p role="status">Loading details…</p>}
        {error && <p role="alert">{error}</p>}
        {result?.limited && <p role="alert">Some service details may be missing.</p>}
        <dl className="runtime">
          <div>
            <dt>PID</dt>
            <dd>{detail?.pid ?? missing}</dd>
          </div>
          <div>
            <dt>Memory</dt>
            <dd>{detail?.memory_bytes == null ? missing : bytes(detail.memory_bytes)}</dd>
          </div>
          <div>
            <dt>Uptime</dt>
            <dd>
              {runtime == null ? missing : serviceUptime(runtime)}
            </dd>
          </div>
        </dl>
        <h3>Unit controls</h3>
        {unit.control ? (
          <>
            <div className="unit-actions">
              {actions.map(([action, label, Icon]) => (
                <button
                  key={action}
                  data-action={action}
                  disabled={
                    disabled ||
                    loading ||
                    (action === 'start' && state === 'active') ||
                    (action === 'stop' && ['inactive', 'unloaded'].includes(state))
                  }
                  onClick={() => run(unit.name, action)}
                >
                  <Icon size={16} />
                  {label}
                </button>
              ))}
            </div>
            <p>Changes require confirmation. Linux may ask for authentication.</p>
          </>
        ) : (
          <p>Read only</p>
        )}
        <h3>Unit file</h3>
        <dl className="unit-file">
          <div>
            <dt>Loaded</dt>
            <dd>{detail?.fragment ?? missing}</dd>
          </div>
          <div>
            <dt>Preset</dt>
            <dd>{detail?.preset ?? missing}</dd>
          </div>
          <div>
            <dt>Fragment type</dt>
            <dd>{detail?.fragment?.endsWith('.service') ? 'systemd service' : missing}</dd>
          </div>
          <div>
            <dt>Service type</dt>
            <dd>{detail?.service_type ?? missing}</dd>
          </div>
        </dl>
        <RelatedEvents service={unit.name} />
      </div>
    </>
  )
}

function Units({ units, search, run, disabled }: Controls & { units: Unit[]; search: string }) {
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
          <button
            key={value}
            data-state={value}
            aria-pressed={state === value}
            onClick={() => setState(value)}
          >
            {value || 'All'}{' '}
            <strong>{value ? units.filter((u) => u.state === value).length : units.length}</strong>
          </button>
        ))}
      </div>
      {unit && (
        <Drawer
          key={unit.name}
          unit={unit}
          close={() => select('')}
          run={run}
          disabled={disabled}
        />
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
              {rows.map((u) => {
                const Icon = serviceIcon(u.name)
                return (
                  <tr
                    key={u.name}
                    data-selected={selected === u.name}
                    onClick={() => select(u.name)}
                  >
                    <td>
                      <button className="unit-name" aria-haspopup="dialog" aria-label={u.name}>
                        <span className="unit-icon" data-control={u.control}>
                          <Icon size={16} />
                        </span>
                        <span>{u.name}</span>
                        {u.control && <small>controllable</small>}
                      </button>
                    </td>
                    <td>
                      <StateBadge state={u.state} />
                    </td>
                    <td>
                      <span className="startup">{u.startup}</span>
                    </td>
                    <td>
                      <div className="unit-description">
                        {u.description}
                        <ChevronRight size={16} />
                      </div>
                    </td>
                  </tr>
                )
              })}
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
      <div className="service-head">
        <div className="service-hint">
          <Info size={16} aria-hidden />
          <p>
            Select a service to view details. Only <strong>Bluetooth</strong> and{' '}
            <strong>CUPS</strong> support manual controls.
          </p>
          <button
            aria-label="Reload services"
            title="Reload services"
            disabled={busy}
            onClick={() => refresh((n) => n + 1)}
          >
            <RefreshCw size={15} />
          </button>
        </div>
        <label className="service-search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            aria-label="Search services"
            placeholder="Search services or descriptions..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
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
