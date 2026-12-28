import {
  Battery,
  BatteryLow,
  BatteryMedium,
  BatteryFull,
  HeartPulse,
  Fan,
  Thermometer,
} from 'lucide-react'
import type { History } from '../hooks/useMetrics'
import type { Metrics } from '../types/metrics'
import { Timestamp, Traffic, ResourceCard, rate, failure } from './Metrics'

const pct = (v: number | null) => (v === null ? 'Unavailable' : v.toFixed(1) + '%')
function BatteryIcon({ level }: { level: number | null | undefined }) {
  const Icon =
    level == null ? Battery : level <= 20 ? BatteryLow : level < 80 ? BatteryMedium : BatteryFull
  return (
    <Icon
      aria-hidden
      className={level == null ? undefined : level <= 20 ? 'danger' : 'battery-level'}
    />
  )
}

function Detail({
  title,
  at,
  items,
}: {
  title: string
  at: string
  items: [string, string, (number | null)?][]
}) {
  return (
    <section className="card">
      <div className="section-title">
        <h2>
          {title.startsWith('Battery') ? (
            <BatteryIcon level={items.find(([name]) => name === 'Charge')?.[2]} />
          ) : title.startsWith('Fans') ? (
            <Fan aria-hidden />
          ) : title.startsWith('Temperatures') ? (
            <Thermometer />
          ) : null}
          {title}
        </h2>
        <Timestamp at={at} />
      </div>
      {items.length ? (
        items.map(([name, value, level], index) => (
          <div className="pair" key={index}>
            <span>
              {name === 'Health' && <HeartPulse aria-hidden className="health-icon" />}
              {name}
            </span>
            {level != null && (
              <span className="gauge" aria-hidden>
                <i
                  className={name === 'Charge' ? 'charge' : ''}
                  style={{ width: Math.max(0, Math.min(100, level)) + '%' }}
                />
              </span>
            )}
            <strong>{value}</strong>
          </div>
        ))
      ) : (
        <p>Unavailable</p>
      )}
    </section>
  )
}

export function Drives({ sample }: { sample: Metrics['drives'] }) {
  return (
    <Detail
      title="SSD throughput"
      at={sample.measured_at}
      items={Object.entries(sample.value?.devices ?? {}).map(([name, d]) => [
        name + ' · ' + (d.model ?? 'Unknown model'),
        'Read ' + rate(d.read_bps, d.status) + ' · Write ' + rate(d.write_bps, d.status),
      ])}
    />
  )
}

export function systemSummary(processor: Metrics['processor']) {
  const info = processor.value
  if (!info) return failure(processor.error)
  const model = info.model?.match(/\bi[3579]-[\w]+/i)?.[0] ?? info.model ?? 'Processor'
  return info.uptime_seconds == null
    ? model
    : model + ', running for ' + formatUptime(info.uptime_seconds)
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

export function Hardware({
  data,
  history,
  page,
}: {
  data: Metrics
  history: History
  page: 'Power & Thermals' | 'Storage & Disks'
}) {
  const { sensors, batteries, drives, network } = data
  if (page === 'Storage & Disks')
    return (
      <div className="hardware">
        <ResourceCard resource="Root disk /" data={data} history={history} />
        <Traffic sample={network} />
        <Drives sample={drives} />
        <Detail
          title="Network adapters"
          at={network.measured_at}
          items={Object.entries(network.value?.interfaces ?? {}).map(([name, item]) => [
            name,
            item.model ?? 'Unavailable',
          ])}
        />
      </div>
    )
  function sensorPanel(unit: '°C' | 'RPM') {
    return (
      <Detail
        title={(unit === 'RPM' ? 'Fans' : 'Temperatures') + ' · hwmon'}
        at={sensors.measured_at}
        items={(sensors.value ?? [])
          .filter((s) => s.unit === unit)
          .map((s) => [
            s.name,
            s.value === null ? 'Unavailable' : s.value + ' ' + unit,
            unit === '°C' ? s.value : null,
          ])}
      />
    )
  }

  return (
    <div className="hardware">
      <div className="thermal">
        <div className="hardware">
          {batteries.value?.length ? (
            batteries.value.map((b) => (
              <Detail
                key={b.name}
                title={'Battery · ' + b.name}
                at={batteries.measured_at}
                items={[
                  ['Charge', pct(b.charge_percent), b.charge_percent],
                  ['Health', pct(b.health_percent)],
                ]}
              />
            ))
          ) : (
            <Detail title="Battery" at={batteries.measured_at} items={[]} />
          )}
          {sensorPanel('RPM')}
        </div>
        <div className="hardware">{sensorPanel('°C')}</div>
      </div>
    </div>
  )
}
