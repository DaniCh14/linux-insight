import {
  Battery,
  BatteryLow,
  BatteryMedium,
  BatteryFull,
  HeartPulse,
  Fan,
  Thermometer,
} from 'lucide-react'
import type { Metrics } from '../types/metrics'
import { Timestamp, rate, failure } from './Metrics'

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

type DetailItem = [string, string, (number | null)?]

function DetailRows({ items }: { items: DetailItem[] }) {
  return items.map(([name, value, level], index) => (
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
}

const categories = ['CPU', 'GPU', 'Storage', 'System', 'Other'] as const
type Category = (typeof categories)[number]

function temperatureCategory(name: string): Category {
  const [chip = '', label = ''] = name.toLowerCase().split(' · ')
  if (/^(coretemp|k10temp|k8temp|zenpower|cpu_thermal|cpu_temp)$/.test(chip)) return 'CPU'
  if (/^(amdgpu|radeon|nouveau|nvidia|i915|xe|gpu_thermal)$/.test(chip)) return 'GPU'
  if (/^(nvme|drivetemp|hddtemp)$/.test(chip)) return 'Storage'
  if (/^(acpi|iwlwifi|wifi|mt7|ath1[012]k|rtw8|pch_|nct[0-9]|it87|asus_|gigabyte|dell_smm)/.test(chip))
    return 'System'
  if (/\b(acpi|wi[- ]?fi|motherboard|mainboard|chipset|pch|vrm|system)\b/.test(chip + ' ' + label))
    return 'System'
  return 'Other'
}

function TemperatureGroups({ items }: { items: DetailItem[] }) {
  const groups = new Map<Category, DetailItem[]>()
  for (const item of items) {
    const category = temperatureCategory(item[0])
    const group = groups.get(category) ?? []
    group.push(item)
    groups.set(category, group)
  }
  return categories.map((category) => {
    const group = groups.get(category)
    return group && (
      <section className="temperature-group" key={category}>
        <h3>{category}</h3>
        <DetailRows items={group} />
      </section>
    )
  })
}

function Detail({
  title,
  at,
  items,
  temperatures = false,
}: {
  title: string
  at: string
  items: DetailItem[]
  temperatures?: boolean
}) {
  return (
    <section className="card">
      <div className="section-title">
        <h2>
          {title.startsWith('Battery') ? (
            <BatteryIcon level={items.find(([name]) => name === 'Charge')?.[2]} />
          ) : title.startsWith('Fans') ? (
            <Fan aria-hidden />
          ) : temperatures ? (
            <Thermometer />
          ) : null}
          {title}
        </h2>
        <Timestamp at={at} />
      </div>
      {items.length ? (
        temperatures ? (
          <TemperatureGroups items={items} />
        ) : (
          <DetailRows items={items} />
        )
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

export function Hardware({ data }: { data: Metrics }) {
  const { sensors, batteries } = data
  function sensorPanel(unit: '°C' | 'RPM') {
    return (
      <Detail
        title={(unit === 'RPM' ? 'Fans' : 'Temperatures') + ' · hwmon'}
        temperatures={unit === '°C'}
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
