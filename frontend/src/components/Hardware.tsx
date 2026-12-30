import type { Metrics } from '../types/metrics'
import { Timestamp, rate, failure } from './Metrics'

export function Drives({ sample }: { sample: Metrics['drives'] }) {
  const devices = Object.entries(sample.value?.devices ?? {})
  return (
    <section className="card">
      <div className="section-title">
        <h2>SSD throughput</h2>
        <Timestamp at={sample.measured_at} />
      </div>
      {devices.length ? devices.map(([name, d]) => (
        <div className="pair" key={name}>
          <span>{name} · {d.model ?? 'Unknown model'}</span>
          <strong>Read {rate(d.read_bps, d.status)} · Write {rate(d.write_bps, d.status)}</strong>
        </div>
      )) : <p>Unavailable</p>}
    </section>
  )
}

export function systemSummary(processor: Metrics['processor']) {
  const info = processor.value
  if (!info) return failure(processor.error)
  const model = info.model?.replace(/\(R\)|\(TM\)/gi, '').replace(/^\d+th Gen /, '') ?? info.model ?? 'Processor'
  return info.uptime_seconds == null
    ? model
    : model + '    •    Uptime ' + formatUptime(info.uptime_seconds)
}

const localTime = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

export function BootTime({
  processor,
  compact,
}: {
  processor: Metrics['processor']
  compact?: boolean
}) {
  const info = processor.value
  if (!info?.booted_at) return null
  const boot = new Date(info.booted_at)
  const date =
    boot.toDateString() === new Date(processor.measured_at).toDateString()
      ? ''
      : boot.toLocaleDateString('en-GB') + ' '
  const source = info.uptime_source === 'timesync' ? 'First clock sync' : 'Linux uptime'
  return (
    <time dateTime={info.booted_at} title={source + ' · ' + boot.toLocaleString()}>
      Started {compact ? '' : date}
      {localTime.format(boot)}
      {!compact && ' · local'}
    </time>
  )
}

export function formatUptime(seconds: number | null) {
  if (seconds == null) return 'Unavailable'
  const days = Math.floor(seconds / 86400)
  return (
    (days ? days + 'd ' : '') +
    Math.floor((seconds / 3600) % 24) +
    ' h ' +
    Math.floor((seconds / 60) % 60) +
    ' min'
  )
}
