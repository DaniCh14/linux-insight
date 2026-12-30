import { useState } from 'react'
import { Activity, Cpu, CircuitBoard, HardDrive, Thermometer, Monitor, Clock,
  Battery, BatteryLow, BatteryMedium, BatteryFull, HeartPulse, Fan } from 'lucide-react'
import type { Metrics } from '../types/metrics'
import { failure } from './Metrics'
import '../styles/thermals.css'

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

type Reading = { name: string; chip: string; label: string; value: number | null }
type Group = { category: Category; title: string; rows: Reading[]; primary: Reading }
const icons = { CPU: Cpu, GPU: Monitor, Storage: HardDrive, System: CircuitBoard, Other: Thermometer }
const byLabel = new Intl.Collator('en', { numeric: true })

function groupTemperatures(sensors: Metrics['sensors']['value']) {
  const buckets: Record<Category, Reading[]> = { CPU: [], GPU: [], Storage: [], System: [], Other: [] }
  for (const { name, unit, value } of sensors ?? []) {
    if (unit !== '°C') continue
    const [chip = '', label = ''] = name.split(' · ')
    buckets[temperatureCategory(name)].push({ name, chip, label, value })
  }
  const groups: Group[] = []
  for (const category of categories) {
    const rows = buckets[category]
    if (!rows.length) continue
    rows.sort((a, b) => byLabel.compare(a.label, b.label))
    const preferred = category === 'CPU' ? /^(package|tctl|tdie)/i
      : category === 'Storage' ? /^composite/i : /^edge$/i
    const valid = rows.filter((row) => row.value !== null)
    const primary = valid.find((row) => ['CPU', 'Storage', 'GPU'].includes(category) && preferred.test(row.label))
      ?? valid.reduce((a, b) => (a.value ?? -Infinity) >= (b.value ?? -Infinity) ? a : b, valid[0] ?? rows[0]!)
    const title = category === 'CPU' ? 'Processor'
      : category === 'Storage' && rows.every((r) => /^nvme$/i.test(r.chip)) ? 'NVMe SSD' : category
    groups.push({ category, title, rows, primary })
  }
  return groups
}

function rowName(row: Reading, category: Category) {
  if (category === 'System' && /^temp\d+$/i.test(row.label)) {
    if (/^acpi/i.test(row.chip)) return 'ACPI'
    if (/^(iwlwifi|wifi|mt7|ath1[012]k|rtw8)/i.test(row.chip)) return 'Wi-Fi'
  }
  return row.label || row.chip
}

const width = (v: number) => Math.min(100, Math.max(0, v)) + '%'

function TemperatureScale({ value, fahrenheit }: { value: number | null; fahrenheit: boolean }) {
  return (
    <div className="temperature-scale" aria-hidden>
      <div>{value != null && <i style={{ left: width(value) }} />}</div>
      {[0, 25, 50, 75, 100].map((n) => (
        <span key={n} style={{ left: n + '%' }}>{fahrenheit ? n * 1.8 + 32 : n}</span>
      ))}
    </div>
  )
}

function Power({ batteries }: { batteries: Metrics['batteries'] }) {
  return (
    <section className="power">
      <h2>Power</h2>
      {batteries.value?.length ? batteries.value.map((b) => (
        <div key={b.name} title={b.name + ' · ' + new Date(batteries.measured_at).toLocaleString('en-GB')}>
          <h3>
            <BatteryIcon level={b.charge_percent} />
            Battery{batteries.value!.length > 1 && ' · ' + b.name}
            <span>{b.charge_percent == null ? 'Unavailable' : Number(b.charge_percent.toFixed(1)) + '%'}</span>
          </h3>
          {b.charge_percent != null && <div className="thermal-bar"><i style={{ width: width(b.charge_percent) }} /></div>}
          <div className="battery-health">
            <span><HeartPulse aria-hidden className="health-icon" />Health</span>
            <span>{pct(b.health_percent)}</span>
          </div>
        </div>
      )) : <p>Battery · {failure(batteries.error)}</p>}
    </section>
  )
}

function SensorRows({ group, featured, format }: {
  group: Group
  featured: boolean
  format: (v: number | null) => string
}) {
  const { category, title, rows, primary } = group
  const cores = featured && category === 'CPU'
  const visible = cores && /^(package|tctl|tdie)/i.test(primary.label)
    ? rows.filter((r) => r !== primary) : rows
  if (!visible.length) return null
  return (
    <section className={cores ? 'core-readings' : 'sensor-readings'}>
      <h3>{cores ? 'Core temperatures' : title}</h3>
      <div style={cores ? { gridTemplateRows: 'repeat(' + Math.ceil(visible.length / 2) + ', auto)' } : undefined}>
        {visible.map((row, i) => {
          const label = rowName(row, category)
          const showChip = label !== row.chip && (category === 'System' || category === 'Other' || row.chip !== primary.chip)
          return (
            <div key={i} title={row.name}>
              <span>{label}{showChip && <small>{row.chip}</small>}</span>
              {cores && <div className="thermal-bar">{row.value != null && <i style={{ width: width(row.value) }} />}</div>}
              <strong>{format(row.value)}</strong>
            </div>
          )
        })}
      </div>
    </section>
  )
}

export function Thermals({ data, status, retry }: { data: Metrics; status?: string; retry?: () => void }) {
  const [selected, select] = useState<Category>('CPU')
  const [fahrenheit, setFahrenheit] = useState(false)
  const { sensors, batteries } = data
  const groups = groupTemperatures(sensors.value)
  const active = groups.find((g) => g.category === selected) ?? groups[0]
  const fans = sensors.value?.filter((s) => s.unit === 'RPM') ?? []
  function format(v: number | null) {
    if (v == null) return 'Unavailable'
    return fahrenheit ? Number((v * 1.8 + 32).toFixed(2)) + ' °F' : v + ' °C'
  }
  return (
    <div className="thermals">
      <div className="thermal-summary">
        <h1><Activity aria-hidden />Power &amp; Thermals</h1>
        {status && <p role="status">{status}{retry && <button onClick={retry}>Retry</button>}</p>}
        <section>
          <h2>Temperatures</h2>
          {groups.map((group) => {
            const Icon = icons[group.category]
            return (
              <button key={group.category} aria-pressed={group === active} onClick={() => select(group.category)}>
                <Icon aria-hidden />{group.title} <span>{format(group.primary.value)}</span>
              </button>
            )
          })}
        </section>
        <Power batteries={batteries} />
        {fans.length > 0 && <section>
          <h2><Fan aria-hidden />Fans</h2>
          {fans.map((fan, i) => <div className="fan-reading" key={i}>
            {fan.name}<span>{fan.value == null ? 'Unavailable' : fan.value + ' RPM'}</span>
          </div>)}
        </section>}
        <div className="thermal-time">
          <Clock aria-hidden />
          <time title="Local sensor sample time" dateTime={sensors.measured_at}>
            {new Date(sensors.measured_at).toLocaleTimeString('en-GB')}
          </time>
        </div>
      </div>
      <div className="thermal-detail">
        {active ? <>
          <div className="thermal-heading">
            <h2>{active.title} <small>{active.primary.chip}</small></h2>
            <div role="group" aria-label="Temperature unit">
              {[false, true].map((f) => <button key={String(f)} aria-pressed={fahrenheit === f}
                onClick={() => setFahrenheit(f)}>{f ? '°F' : '°C'}</button>)}
            </div>
          </div>
          <div className="thermal-feature">
            <div title={active.primary.name}>
              <strong>{format(active.primary.value)}</strong>
              {active.category === 'CPU' && /^package id 0$/i.test(active.primary.label)
                ? 'Package' : rowName(active.primary, active.category)}
            </div>
            <TemperatureScale value={active.primary.value} fahrenheit={fahrenheit} />
          </div>
          <SensorRows group={active} featured format={format} />
          <div className="thermal-others">
            {groups.filter((g) => g !== active).map((g) =>
              <SensorRows key={g.category} group={g} featured={false} format={format} />)}
          </div>
        </> : <p>Temperatures · {failure(sensors.error)}</p>}
      </div>
    </div>
  )
}
