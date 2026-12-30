import { groupTemperatures, type Category, type Group, type Reading } from '../temperatures'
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

const icons = { CPU: Cpu, GPU: Monitor, Storage: HardDrive, System: CircuitBoard, Other: Thermometer }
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
      {batteries.value?.length ? batteries.value.map((b) => (
        <div key={b.name} title={b.name + ' · ' + new Date(batteries.measured_at).toLocaleString('en-GB')}>
          <h3>
            <BatteryIcon level={b.charge_percent} />
            Battery{batteries.value!.length > 1 && ' · ' + b.name}
          </h3>
          {b.charge_percent != null && <div className="thermal-bar"><i style={{ width: width(b.charge_percent) }} /></div>}
          <span>{b.charge_percent == null ? 'Unavailable' : Number(b.charge_percent.toFixed(1)) + '%'}</span>
          <div className="battery-health">
            <span><HeartPulse aria-hidden className="health-icon" />Health</span>
            <span>{pct(b.health_percent)}</span>
          </div>
        </div>
      )) : <p>Battery · {failure(batteries.error)}</p>}
    </section>
  )
}

function SensorRows({ group, select, format }: {
  group: Group
  select?: (category: Category) => void
  format: (v: number | null) => string
}) {
  const { category, title, rows, primary } = group
  const Icon = icons[category]
  const cores = !select && category === 'CPU'
  const visible = cores && /^(package|tctl|tdie)/i.test(primary.label)
    ? rows.filter((r) => r !== primary) : rows
  if (!visible.length) return null
  return (
    <section className={cores ? 'core-readings' : 'sensor-readings'}>
      {cores ? <h3>Core temperatures</h3> : select && (
        <h3>
          <button onClick={() => select(category)} title={'Show ' + title + ' on the scale'}>
            <Icon aria-hidden />{title}
          </button>
        </h3>
      )}
      <div style={cores ? { gridTemplateRows: 'repeat(' + Math.ceil(visible.length / 2) + ', auto)' } : undefined}>
        {visible.map((row, i) => {
          const label = rowName(row, category)
          const showChip = label !== row.chip && (category === 'System' || category === 'Other' || row.chip !== primary.chip)
          return (
            <div key={i} title={row.name}>
              <span>{label}{showChip && <small>{row.chip}</small>}</span>
              <div className="thermal-bar">{row.value != null && <i style={{ width: width(row.value) }} />}</div>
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
  const ActiveIcon = active ? icons[active.category] : Thermometer
  const fans = sensors.value?.filter((s) => s.unit === 'RPM') ?? []
  function format(v: number | null) {
    if (v == null) return 'Unavailable'
    return fahrenheit ? Number((v * 1.8 + 32).toFixed(2)) + ' °F' : v + ' °C'
  }
  return (
    <div className="thermals">
      <div className="thermal-summary">
        <h1><Activity aria-hidden />Power &amp; Thermals</h1>
        <Power batteries={batteries} />
        <div className="thermal-time">
          <Clock aria-hidden />
          <time title="Local sensor sample time" dateTime={sensors.measured_at}>
            {new Date(sensors.measured_at).toLocaleTimeString('en-GB')}
          </time>
        </div>
      </div>
      {status && <p role="status">{status}{retry && <button onClick={retry}>Retry</button>}</p>}
      <div className="thermal-detail">
        {active ? <>
          <div className="thermal-heading">
            <h2><ActiveIcon aria-hidden />{active.title} <small>{active.primary.chip}</small></h2>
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
          <SensorRows group={active} format={format} />
          <div className="thermal-others">
            {groups.filter((g) => g !== active).map((g) =>
              <SensorRows key={g.category} group={g} select={select} format={format} />)}
          </div>
        </> : <p>Temperatures · {failure(sensors.error)}</p>}
        {fans.length > 0 && <section className="thermal-fans">
          <h2><Fan aria-hidden />Fans</h2>
          {fans.map((fan, i) => <div className="fan-reading" key={i}>
            {fan.name}<span>{fan.value == null ? 'Unavailable' : fan.value + ' RPM'}</span>
          </div>)}
        </section>}
      </div>
    </div>
  )
}
