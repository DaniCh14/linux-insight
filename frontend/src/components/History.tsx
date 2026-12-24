import { Activity, ChevronRight, CircleCheck, Clock3, Bell } from 'lucide-react'
import { useState } from 'react'
import { labels, type HistoryPage, type Period } from '../api/history'
import { useHistory } from '../hooks/useHistory'
import { Chart } from './Chart'

const earliest = '2026-12-24T00:00'
const firstDay = Date.parse(earliest)
const hour = 3600000
const ranges = [
  ['Last hour', hour],
  ['Last 24 hours', 24 * hour],
  ['Last 7 days', 168 * hour],
] as const

function stamp(time: number | string) {
  return new Date(time).toLocaleString(undefined, { hourCycle: 'h23' })
}

function localInput(time: number) {
  const date = new Date(time)
  return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function CustomRange({ period, apply }: { period: Period; apply: (next: Period) => void }) {
  const [error, setError] = useState('')
  const [end] = useState(() => typeof period === 'number' ? Date.now() : period.end)
  const start = Math.max(firstDay, typeof period === 'number' ? end - period : period.start)
  return (
    <form className="history-search" onSubmit={event => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      const from = String(fields.get('from'))
      const to = String(fields.get('to'))
      const start = Date.parse(from)
      const end = Date.parse(to)
      if (!Number.isFinite(start) || !Number.isFinite(end) ||
          localInput(start) !== from || localInput(end) !== to) {
        setError('Choose valid local times.')
      } else if (start < firstDay) {
        setError('Monitoring started on 24 December 2026.')
      } else if (start >= end) {
        setError('Choose an end time after the start.')
      } else if (end > Date.now()) {
        setError('Choose an end time in the past.')
      } else if (end - start > 31 * 24 * hour) {
        setError('Choose a range of up to 31 days.')
      } else {
        setError('')
        apply({ start, end })
      }
    }}>
      <p className="note">Monitoring started on 24 December 2026.</p>
      <label>From
        <input required type="datetime-local" name="from" min={earliest}
          defaultValue={localInput(start)} />
      </label>
      <label>To
        <input required type="datetime-local" name="to" min={earliest}
          defaultValue={localInput(end)} />
      </label>
      <button type="submit">Apply range</button>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}

type LogLink = { onLogs?: (at: number) => void }

export function History({ onLogs }: LogLink) {
  const [period, setPeriod] = useState<Period>(hour)
  const [custom, setCustom] = useState(false)
  return (
    <div className="history-page">
      <section className="card history-range">
        <div className="toolbar">
          <h2><Clock3 aria-hidden />Time range</h2>
          <div className="filters" role="group" aria-label="Time range">
            {ranges.map(([label, duration]) => (
              <button key={label} aria-pressed={!custom && period === duration}
                onClick={() => { setCustom(false); setPeriod(duration) }}>
                {label}
              </button>
            ))}
            <button aria-pressed={custom} onClick={() => setCustom(true)}>Custom range</button>
          </div>
        </div>
        <p>Local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
        {custom && <CustomRange period={period} apply={setPeriod} />}
      </section>
      <HistoryView key={JSON.stringify(period)} period={period} onLogs={onLogs} />
    </div>
  )
}

const ruleTitles = {
  cpu: 'High CPU usage',
  ram: 'High RAM usage',
  swap: 'High swap usage',
  disk: 'Root disk almost full',
}

function duration(seconds: number) {
  return seconds && seconds % 60 === 0 ? seconds / 60 + ' min' : seconds + ' s'
}

function SessionAlerts({ alerts, rules, onLogs }: LogLink & Pick<HistoryPage, 'alerts' | 'rules'>) {
  const [open, setOpen] = useState(false)
  const metrics = Object.keys(rules) as (keyof typeof labels)[]
  return (
    <section className="card session-alerts">
      <div className="toolbar">
        <h2><Activity aria-hidden />Recent alerts · Current session</h2>
        <span className={alerts.length ? 'alert-count warning' : 'alert-count'} role="status">
          {alerts.length ? <Bell size={14} aria-hidden /> : <CircleCheck size={14} aria-hidden />}
          {alerts.length
            ? alerts.length + (alerts.length === 1 ? ' recent alert' : ' recent alerts')
            : 'No alerts this session'}
        </span>
        <button className="rules-button" aria-expanded={open}
          onClick={() => setOpen(!open)}>
          <ChevronRight size={14} aria-hidden />
          Alert rules ({metrics.length})
        </button>
      </div>
      {open && (
        <div className="rule-list">
          {alerts.map((alert, index) => (
            <div className="pair" key={index} data-metric={alert.metric}>
              <strong>{labels[alert.metric]} · {alert.value.toFixed(1)}%</strong>
              <time dateTime={alert.measured_at}>{stamp(alert.measured_at)}</time>
              {onLogs && <button onClick={() => onLogs(Date.parse(alert.measured_at))}>View related logs</button>}
            </div>
          ))}
          {!metrics.length && <p>No alert rules configured.</p>}
          {metrics.map((metric) => {
            const rule = rules[metric]!
            return (
              <div className="rule-row" data-metric={metric} key={metric}>
                <div>
                  <h3>{ruleTitles[metric]}</h3>
                  <p>Above {rule.threshold}% for {duration(rule.duration)} · Cooldown {duration(rule.cooldown)}</p>
                </div>
                <span>Active</span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function HistoryView({ period, onLogs }: LogLink & { period: Period }) {
  const { data, failed } = useHistory(period)
  if (!data) return <p role="status">{failed ? 'History disconnected. Retrying…' : 'Loading history…'}</p>
  const { rows, alerts, rules } = data
  return (
    <>
      {failed && <p role="alert">History disconnected. Showing stale results.</p>}
      {!data.configured && <p role="alert">Invalid backend settings. Check the effective rules and retention below.</p>}
      <SessionAlerts alerts={alerts} rules={rules} onLogs={onLogs} />
      <section className="card history-usage">
        <h2>Average usage · {data.retention_days} {data.retention_days === 1 ? 'day' : 'days'} retained</h2>
        {!data.available && <p role="alert">History storage unavailable. Records may be incomplete.</p>}
        {rows.length === 0 && data.available && <p>No records in this range yet.</p>}
        {rows.length > 0 && (
          <>
            <p>Recorded from {stamp(rows[0]!.end_ms)} – {stamp(rows.at(-1)!.end_ms)}</p>
            {rows.slice(1).some(row => row.gap) && <p className="gap-badge">Gap in recording</p>}
            <div className="resources">
              {(Object.keys(labels) as (keyof typeof labels)[]).map(key => {
                const points = rows.flatMap((row, i) => [
                  ...(i && row.gap ? [{ at: '', value: null }] : []),
                  { at: new Date(row.end_ms).toISOString(), value: row[key] },
                ])
                const latest = rows.at(-1)![key]
                return (
                  <section className="history-plot" data-metric={key} key={key}>
                    <h2>{labels[key]} <span>{latest === null ? 'Unavailable' : latest.toFixed(1) + '%'}</span></h2>
                    <Chart area formatTime={stamp} points={points} name={labels[key] + ' average'} />
                  </section>
                )
              })}
            </div>
          </>
        )}
      </section>
    </>
  )
}
