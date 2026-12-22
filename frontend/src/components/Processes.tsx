import { AppIcon } from './AppIcon'
import { useState, useEffect, useRef } from 'react'
import { useWindowMatches } from '../hooks/useWindowMatches'
import { stop } from '../api/metrics'
import type { Metrics, ProcessRow } from '../types/metrics'
import { bytes, Timestamp, failure } from './Metrics'

const columns = { name: 'Application / process', pid: 'PID', cpu_percent: 'CPU', rss_bytes: 'RAM' }
type Sort = keyof typeof columns
const identity = (row: ProcessRow) => JSON.stringify([row.pid, row.start, row.name])
const cpu = (value: number | null) => (value === null ? 'Unavailable' : value.toFixed(1) + '%')

function firefoxMetrics(rows: ProcessRow[]) {
  return rows
    .filter(
      (row) =>
        row.owned &&
        /^firefox(?:-bin|-esr)?$/i.test(row.executable ?? '') &&
        /^(?:isolated web|web content|webisolated|serviceworker)/i.test(row.name),
    )
    .map((row) => ({
      pid: row.pid,
      start: row.start,
      cpu: row.cpu_percent,
      ram: row.rss_bytes,
      cpuLabel: cpu(row.cpu_percent),
      ramLabel: bytes(row.rss_bytes),
    }))
}

export function FirefoxTabs({
  sample,
  live,
  term = '',
  compact = false,
}: {
  sample: Metrics['processes']
  live: boolean
  term?: string
  compact?: boolean
}) {
  return (
    <div
      id="linux-insight-tabs"
      data-search={term}
      data-compact={compact || undefined}
      data-firefox={
        live && sample.value ? JSON.stringify(firefoxMetrics(sample.value.rows)) : undefined
      }
    />
  )
}

function appName(row: ProcessRow) {
  return row.application || row.name
}

function processLabel(row: ProcessRow) {
  return [...new Set([appName(row), row.name, row.executable].filter(Boolean))].join(' · ')
}

export function Leaders({ rows }: { rows: ProcessRow[] }) {
  const apps = new Map<
    string,
    {
      name: string
      executable: ProcessRow['executable']
      cpu_percent: number | null
      rss_bytes: number
    }
  >()
  for (const row of rows) {
    const name = appName(row)
    const app = apps.get(name) ?? {
      name,
      executable: row.executable,
      cpu_percent: null,
      rss_bytes: 0,
    }
    if (row.cpu_percent !== null) app.cpu_percent = (app.cpu_percent ?? 0) + row.cpu_percent
    app.rss_bytes += row.rss_bytes
    apps.set(name, app)
  }
  return (
    <div className="leaders">
      {(['cpu_percent', 'rss_bytes'] as const).map((key) => {
        const top = [...apps.values()]
          .filter((app) => app[key] !== null)
          .sort((a, b) => b[key]! - a[key]!)
          .slice(0, 5)
        return (
          <section className="card" key={key}>
            <h2>Top apps by {columns[key]}</h2>
            {top.length ? (
              top.map((app) => (
                <div className="pair" key={app.name}>
                  <span className="app-label">
                    <AppIcon name={app.name} executable={app.executable} />
                    {app.name}
                  </span>
                  <strong>
                    {key === 'cpu_percent' ? cpu(app.cpu_percent) : bytes(app.rss_bytes)}
                  </strong>
                </div>
              ))
            ) : (
              <p>Unavailable</p>
            )}
          </section>
        )
      })}
    </div>
  )
}

function Confirm({
  row,
  force,
  close,
  submit,
}: {
  row: ProcessRow
  force: boolean
  close: () => void
  submit: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const title = force ? 'Force stop' : 'End task'
  return (
    <dialog ref={ref} onCancel={close} aria-labelledby="confirm">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <h2 id="confirm">
          {title} · {processLabel(row)} (PID {row.pid})?
        </h2>
        <p>{force ? 'This immediately kills the process. ' : ''}Unsaved work may be lost.</p>
        <div className="flex gap-3">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="danger">{title}</button>
        </div>
      </form>
    </dialog>
  )
}

export function Processes({
  sample,
  live,
  initialSearch,
  tabsOnly,
}: {
  sample: Metrics['processes']
  live: boolean
  initialSearch: string
  tabsOnly: boolean
}) {
  const [filter, setFilter] = useState('All')
  const browser = tabsOnly || filter === 'Firefox Tabs'
  const [sort, setSort] = useState<Sort>('cpu_percent')
  const [ascending, setAscending] = useState(false)
  const [query, setQuery] = useState(initialSearch)
  const [choice, choose] = useState<{ row: ProcessRow; force: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const rows = sample.value?.rows ?? []
  const current = choice && rows.find((row) => row.owned && identity(row) === identity(choice.row))
  const term = query.trim().toLowerCase()
  const matches = useWindowMatches(term, sample.measured_at, live && !!sample.value && !browser)
  const direct = (row: ProcessRow) =>
    !term ||
    [row.name, row.application, row.executable, String(row.pid)].some((field) =>
      field?.toLowerCase().includes(term),
    )
  const desktopMatch = (row: ProcessRow) =>
    matches?.find((hit) => hit.pid === row.pid && hit.start === row.start)
  const selected = rows.filter(
    (row) => !browser && (filter === 'All' || (filter === 'User') === row.owned),
  )
  const hosts = selected.filter((row) => !direct(row) && desktopMatch(row))
  const visible = selected.filter(direct).sort((a, b) => {
    if (sort === 'name') return (ascending ? 1 : -1) * appName(a).localeCompare(appName(b))
    const x = a[sort],
      y = b[sort]
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    return (ascending ? 1 : -1) * (x - y)
  })
  async function submit() {
    if (!choice || !current || !live || busy) return
    const { row, force } = choice
    choose(null)
    setBusy(true)
    const result = await stop(row, force)
    setMessage(row.name + ' (PID ' + row.pid + ') · ' + result.message)
    setPending(result.pending && !force ? identity(row) : null)
    setBusy(false)
  }
  const gone = sample.value && pending && !rows.some((row) => identity(row) === pending)
  return (
    <>
      <section className="processes">
        <div className="toolbar">
          <input
            aria-label="Filter processes"
            placeholder="App, website, tab title or PID"
            type="search"
            maxLength={128}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {!tabsOnly && (
            <div className="filters">
              {['All', 'Firefox Tabs', 'System', 'User'].map((name) => (
                <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
        {(browser || filter === 'All') && <FirefoxTabs sample={sample} live={live} term={term} />}
        {browser && (
          <p className="extension-help card">
            Load Linux Insight Tabs in this Firefox profile and reload the dashboard to see
            individual tabs.
          </p>
        )}
        {!browser && (
          <section className="card traffic">
            <div className="section-title">
              <h2>
                {term ? 'Search results' : 'System Processes'} · {visible.length}
              </h2>
              <Timestamp at={sample.measured_at} />
            </div>
            {term && live && sample.value && !hosts.length && (
              <p className="desktop-results px-5 pb-3" aria-live="polite">
                {matches === undefined
                  ? 'Checking windows and media sessions…'
                  : matches === null
                    ? 'Desktop search unavailable. Showing application and process matches.'
                    : !visible.length
                      ? 'No matching Linux processes or windows.'
                      : null}
              </p>
            )}
            <div className="desktop-results px-5">
              {hosts.map((row) => (
                <div key={identity(row)} className="pair">
                  <strong>
                    {desktopMatch(row)?.source === 'media' ? 'Media' : 'Window'} · {query.trim()}
                  </strong>
                  <span>Hosted by {appName(row)}</span>
                </div>
              ))}
            </div>
            {term && !visible.length && filter === 'All' && (
              <details className="tab-help px-5 pb-3">
                <summary>How to close a Firefox tab</summary>
                <p>
                  Window and media matches do not identify individual tabs. To see each tab with its
                  own Close tab button, load Linux Insight Tabs in the same Firefox profile.
                </p>
                <ol className="list-decimal pl-5">
                  <li>
                    In Firefox open <code>about:debugging#/runtime/this-firefox</code>.
                  </li>
                  <li>
                    Select Load Temporary Add-on and choose <code>firefox-tabs/manifest.json</code>{' '}
                    in the Linux Insight project.
                  </li>
                  <li>Reload this dashboard. Temporary add-ons expire when Firefox restarts.</li>
                </ol>
              </details>
            )}
            <p className="px-5" aria-live="polite">
              {!sample.value
                ? failure(sample.error)
                : busy
                  ? 'Waiting for response…'
                  : gone
                    ? 'Process exited or no longer visible.'
                    : choice && !current
                      ? 'Process no longer available.'
                      : message}
            </p>
            {!!visible.length && (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {(Object.keys(columns) as Sort[]).map((key) => (
                        <th
                          key={key}
                          aria-sort={
                            sort === key ? (ascending ? 'ascending' : 'descending') : 'none'
                          }
                        >
                          <button
                            onClick={() => {
                              setAscending(
                                sort === key ? !ascending : key === 'name' || key === 'pid',
                              )
                              setSort(key)
                            }}
                          >
                            {columns[key]} {sort === key ? (ascending ? '↑' : '↓') : ''}
                          </button>
                        </th>
                      ))}
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((row) => {
                      const force = pending === identity(row)
                      return (
                        <tr key={identity(row)}>
                          <th scope="row">
                            <div className="app-label">
                              <AppIcon name={appName(row)} executable={row.executable} />
                              <div>
                                {appName(row)}
                                <p>
                                  {[...new Set([row.name, row.executable])]
                                    .filter((label) => label && label !== appName(row))
                                    .join(' · ')}
                                </p>
                              </div>
                            </div>
                          </th>
                          <td>{row.pid}</td>
                          <td>{cpu(row.cpu_percent)}</td>
                          <td>{bytes(row.rss_bytes)}</td>
                          <td>
                            {row.owned ? (
                              <button
                                disabled={!live || busy}
                                onClick={() => choose({ row, force })}
                              >
                                {force ? 'Force stop' : 'End task'}
                              </button>
                            ) : (
                              'Protected'
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="note">
              100% CPU equals one logical CPU. RAM is resident memory. User shows your processes.
              System shows other owners.
            </p>
          </section>
        )}
      </section>
      {!term && !browser && <Leaders rows={selected} />}
      {choice && current && live && (
        <Confirm row={current} force={choice.force} close={() => choose(null)} submit={submit} />
      )}
    </>
  )
}
