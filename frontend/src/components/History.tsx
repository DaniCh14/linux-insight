import { Activity, ChevronRight, CircleCheck, Clock3, Bell } from 'lucide-react'
import { useState } from 'react'
import { labels, type HistoryPage, type Period } from '../api/history'
import { useHistory } from '../hooks/useHistory'
import { RelatedEvents } from './RelatedEvents'
import { Chart } from './Chart'

const earliest = '2026-12-24T00:00'
const firstDay = Date.parse(earliest)
const hour = 3600000
const ranges = [
  ['Last hour', hour],
  ['Last 24 hours', 24 * hour],
  ['Last 7 days', 168 * hour],
] as const

type ClockProps = { twelveHour: boolean }

function twoDigits(value: number) {
  return String(value).padStart(2, '0')
}

function RangeEndpoint({ label, initial, twelveHour }: ClockProps & {
  label: 'From' | 'To'
  initial: number
}) {
  const local = localInput(initial)
  const [hours, setHours] = useState(() => Number(local.slice(11, 13)))
  const offset = twelveHour && hours >= 12 ? 12 : 0
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="range-endpoint">
        <input required type="date" aria-label={label + ' date'} name={label}
          min={earliest.slice(0, 10)} defaultValue={local.slice(0, 10)} />
        <div className="range-clock">
          <select aria-label={label + ' hour'} name={label + 'Hour'} value={twoDigits(hours)}
            onChange={event => setHours(Number(event.target.value))}>
            {Array.from({ length: twelveHour ? 12 : 24 }, (_, i) => (
              <option key={i} value={twoDigits(i + offset)}>{twoDigits(twelveHour && !i ? 12 : i)}</option>
            ))}
          </select>
          <span aria-hidden>:</span>
          <select aria-label={label + ' minute'} name={label + 'Minute'} defaultValue={local.slice(14)}>
            {Array.from({ length: 60 }, (_, i) => <option key={i}>{twoDigits(i)}</option>)}
          </select>
          {twelveHour && (
            <select aria-label={label + ' AM/PM'} value={offset}
              onChange={event => setHours(hours % 12 + Number(event.target.value))}>
              <option value="0">AM</option>
              <option value="12">PM</option>
            </select>
          )}
        </div>
      </div>
    </fieldset>
  )
}

function endpoint(fields: FormData, label: 'From' | 'To') {
  return fields.get(label) + 'T' + fields.get(label + 'Hour') + ':' + fields.get(label + 'Minute')
}

function localInput(time: number) {
  const date = new Date(time)
  return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function CustomRange({ period, apply, twelveHour }: ClockProps & { period: Period; apply: (next: Period) => void }) {
  const [error, setError] = useState('')
  const [end] = useState(() => typeof period === 'number' ? Date.now() : period.end)
  const start = Math.max(firstDay, typeof period === 'number' ? end - period : period.start)
  return (
    <form className="history-search" onSubmit={event => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      const from = endpoint(fields, 'From')
      const to = endpoint(fields, 'To')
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
      <RangeEndpoint label="From" initial={start} twelveHour={twelveHour} />
      <RangeEndpoint label="To" initial={end} twelveHour={twelveHour} />
      <button type="submit">Apply range</button>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}

export function History() {
  const [period, setPeriod] = useState<Period>(hour)
  const [twelveHour, setTwelveHour] = useState(false)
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
        <div className="history-clock">
          <p>Local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
          <div className="filters" role="group" aria-label="Time format">
            <button aria-pressed={!twelveHour} onClick={() => setTwelveHour(false)}>24 h</button>
            <button aria-pressed={twelveHour} onClick={() => setTwelveHour(true)}>12 h (AM/PM)</button>
          </div>
        </div>
        {custom && <CustomRange twelveHour={twelveHour} period={period} apply={setPeriod} />}
      </section>
      <HistoryView twelveHour={twelveHour} key={JSON.stringify(period)} period={period} />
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

function SessionAlerts({ alerts, rules, stamp }: Pick<HistoryPage, 'alerts' | 'rules'> & { stamp: (time: string | number) => string }) {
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
          {alerts.map((alert) => (
            <div className="pair" key={alert.metric + alert.measured_at} data-metric={alert.metric}>
              <strong>{labels[alert.metric]} · {alert.value.toFixed(1)}%</strong>
              <time dateTime={alert.measured_at}>{stamp(alert.measured_at)}</time>
              <RelatedEvents formatTime={stamp} alertAt={Date.parse(alert.measured_at)} />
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

function HistoryView({ period, twelveHour }: ClockProps & { period: Period }) {
  function stamp(time: string | number) {
    return new Date(time).toLocaleString(undefined, { hourCycle: twelveHour ? 'h12' : 'h23' })
  }
  const { data, failed } = useHistory(period)
  if (!data) return <p role="status">{failed ? 'History disconnected. Retrying…' : 'Loading history…'}</p>
  const { rows, alerts, rules } = data
  return (
    <>
      {failed && <p role="alert">History disconnected. Showing stale results.</p>}
      {!data.configured && <p role="alert">Invalid backend settings. Check the effective rules and retention below.</p>}
      <SessionAlerts stamp={stamp} alerts={alerts} rules={rules} />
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
