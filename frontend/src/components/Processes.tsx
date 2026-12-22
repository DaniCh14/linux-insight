import { useState, useEffect, useRef } from 'react'
import { stop } from '../api/metrics'
import type { Metrics, ProcessRow } from '../types/metrics'
import { bytes, Timestamp, failure } from './Metrics'

const columns = { name: 'Process', pid: 'PID', cpu_percent: 'CPU', rss_bytes: 'RAM' }
type Sort = keyof typeof columns
const identity = (row: ProcessRow) => JSON.stringify([row.pid, row.start, row.name])
const cpu = (value: number | null) => (value === null ? 'Unavailable' : value.toFixed(1) + '%')

export function Leaders({ rows }: { rows: ProcessRow[] }) {
  const apps = new Map<string, { name: string; cpu_percent: number | null; rss_bytes: number }>()
  for (const row of rows) {
    const app = apps.get(row.name) ?? { name: row.name, cpu_percent: null, rss_bytes: 0 }
    if (row.cpu_percent !== null) app.cpu_percent = (app.cpu_percent ?? 0) + row.cpu_percent
    app.rss_bytes += row.rss_bytes
    apps.set(row.name, app)
  }
  return (
    <div className="panels">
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
                  <span>{app.name}</span>
                  <strong>{key === 'cpu_percent' ? cpu(app.cpu_percent) : bytes(app.rss_bytes)}</strong>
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
  submit: (code: string) => void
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
          submit(String(new FormData(event.currentTarget).get('code')))
        }}
      >
        <h2 id="confirm">
          {title} · {row.name} (PID {row.pid})?
        </h2>
        <p>{force ? 'This immediately kills the process. ' : ''}Unsaved work may be lost.</p>
        <label>
          Control code from the API terminal
          <input name="code" type="password" required autoComplete="off" />
        </label>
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

export function Processes({ sample, live }: { sample: Metrics['processes']; live: boolean }) {
  const [sort, setSort] = useState<Sort>('cpu_percent')
  const [ascending, setAscending] = useState(false)
  const [query, setQuery] = useState('')
  const [choice, choose] = useState<{ row: ProcessRow; force: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const rows = sample.value?.rows ?? []
  const current = choice && rows.find((row) => row.owned && identity(row) === identity(choice.row))
  const visible = rows
    .filter((row) => (row.name + ' ' + row.pid).toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => {
      const x = a[sort],
        y = b[sort]
      if (x === null || y === null) return Number(x === null) - Number(y === null)
      return (ascending ? 1 : -1) * (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y))
    })
  async function submit(code: string) {
    if (!choice || !current || !live || busy) return
    const { row, force } = choice
    choose(null)
    setBusy(true)
    const result = await stop(row, force, code)
    setMessage(row.name + ' (PID ' + row.pid + ') · ' + result.message)
    setPending(result.pending && !force ? identity(row) : null)
    setBusy(false)
  }
  const gone = sample.value && pending && !rows.some((row) => identity(row) === pending)
  return (
    <>
      <p>
        100% CPU equals one logical CPU. RAM is resident memory. Rankings group matching process names.{' '}
        <Timestamp at={sample.measured_at} />
      </p>
      <Leaders rows={rows} />
      <section className="traffic">
        <div className="toolbar">
          <h2>Processes · {visible.length}</h2>
          <input
            aria-label="Filter processes"
            placeholder="Find name or PID"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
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
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {(Object.keys(columns) as Sort[]).map((key) => (
                  <th
                    key={key}
                    aria-sort={sort === key ? (ascending ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      onClick={() => {
                        setAscending(sort === key ? !ascending : key === 'name' || key === 'pid')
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
                    <th>{row.name}</th>
                    <td>{row.pid}</td>
                    <td>{cpu(row.cpu_percent)}</td>
                    <td>{bytes(row.rss_bytes)}</td>
                    <td>
                      {row.owned ? (
                        <button disabled={!live || busy} onClick={() => choose({ row, force })}>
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
      </section>
      {choice && current && live && (
        <Confirm row={current} force={choice.force} close={() => choose(null)} submit={submit} />
      )}
    </>
  )
}
