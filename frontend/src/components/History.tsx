import { useState } from 'react'
import { labels } from '../api/history'
import { useHistory } from '../hooks/useHistory'
import { Chart } from './Chart'

function stamp(time: number | string) {
  return new Date(time).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
}

export function History() {
  const [before, setBefore] = useState(0)
  return <HistoryView key={before} before={before} navigate={setBefore} />
}

function HistoryView({ before, navigate }: { before: number; navigate: (time: number) => void }) {
  const { data, failed } = useHistory(before)
  if (!data) return <p role="status">{failed ? 'History disconnected. Retrying…' : 'Loading history…'}</p>
  const { rows, alerts, rules, older } = data
  return (
    <>
      {failed && <p role="alert">History disconnected. Showing stale results.</p>}
      {!data.configured && <p role="alert">Invalid backend settings. Check the effective rules and retention below.</p>}
      <section className="card">
        <h2>Recent alerts · Current session</h2>
        <div aria-live="polite">
          {alerts.length === 0 && <p>No alerts this session.</p>}
          {alerts.map((alert, index) => (
            <p key={index}>
              <strong>{labels[alert.metric]} · {alert.value.toFixed(1)}%</strong> · {stamp(alert.measured_at)}
            </p>
          ))}
        </div>
        <details className="note">
          <summary>Alert rules ({Object.keys(rules).length})</summary>
          {Object.entries(rules).map(([key, rule]) => (
            <p key={key}>{labels[key as keyof typeof labels]} above {rule.threshold}% for {rule.duration} s · Cooldown {rule.cooldown} s</p>
          ))}
        </details>
      </section>
      <section className="card">
        <div className="toolbar">
          <h2>10-second averages · {data.retention_days} {data.retention_days === 1 ? 'day' : 'days'} retained</h2>
          <form
            className="history-search"
            onSubmit={event => {
              event.preventDefault()
              const time = event.currentTarget.elements.namedItem('before') as HTMLInputElement
              navigate(time.valueAsNumber)
            }}
          >
            <label>
              Before (UTC)
              <input
                required
                name="before"
                type="datetime-local"
                min="1970-01-01T00:01"
                max={new Date().toISOString().slice(0, 16)}
              />
            </label>
            <button type="submit">Go</button>
          </form>
          <button disabled={older === null} onClick={() => older !== null && navigate(older)}>Older</button>
          <button disabled={!before} onClick={() => navigate(0)}>Latest</button>
        </div>
        {!data.available && <p role="alert">History storage unavailable. Records may be incomplete.</p>}
        {rows.length === 0 && data.available && <p>{before ? 'No earlier records.' : 'Waiting for the first complete interval…'}</p>}
        {rows.length > 0 && (
          <>
            <p>{stamp(rows[0]!.end_ms)} – {stamp(rows.at(-1)!.end_ms)}</p>
            {rows.slice(1).some(row => row.gap) && <p>Gap in recording</p>}
            <div className="resources">
              {(Object.keys(labels) as (keyof typeof labels)[]).map(key => {
                const points = rows.flatMap((row, i) => [
                  ...(i && row.gap ? [{ at: '', value: null }] : []),
                  { at: new Date(row.end_ms).toISOString(), value: row[key] },
                ])
                const latest = rows.at(-1)![key]
                return (
                  <section key={key}>
                    <h2>{labels[key]} <span>{latest === null ? 'Unavailable' : latest.toFixed(1) + '%'}</span></h2>
                    <Chart points={points} name={labels[key] + ' average'} />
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
