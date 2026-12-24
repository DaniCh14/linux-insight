import {
  Clock,
  Gauge,
  Cpu,
  MemoryStick,
  Battery,
  BatteryLow,
  BatteryMedium,
  BatteryFull,
  HeartPulse,
  Fan,
  Thermometer,
  Monitor,
} from 'lucide-react'
import { Chart, timePositions } from './Chart'
import type { History } from '../hooks/useMetrics'
import type { Metrics } from '../types/metrics'
import { Timestamp, Traffic, ResourceCard, bytes, cpuCounts, rate, failure } from './Metrics'

const pct = (v: number | null) => (v === null ? 'Unavailable' : v.toFixed(1) + '%')
const size = (v: number | null | undefined) => (v == null ? 'Unavailable' : bytes(v))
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
  note,
}: {
  note?: string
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
          ) : title.startsWith('GPU') ? (
            <Monitor />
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
      {note && <p className="note">{note}</p>}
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

export function systemSummary(processor: Metrics['processor'], overview: boolean) {
  const info = processor.value
  if (!info) return failure(processor.error)
  const model = info.model?.match(/\bi[3579]-[\w]+/i)?.[0] ?? info.model ?? 'Processor'
  if (!overview) return [model, cpuCounts(info)].filter(Boolean).join(', ')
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

export function BootTime({ processor, compact }: { processor: Metrics['processor']; compact?: boolean }) {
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
      {localTime.format(boot)}{!compact && ' · local'}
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
  color,
  page,
}: {
  data: Metrics
  history: History
  color: string
  page: 'CPU & RAM' | 'GPU & Graphics' | 'Power & Thermals' | 'Storage & Disks'
}) {
  const { processor, gpu, sensors, batteries, memory, drives, network } = data
  const uptime = formatUptime(processor.value?.uptime_seconds ?? null)
  const positions = timePositions(history.map((m) => m?.cpu.measured_at ?? ''))
  const start = history.find((m) => m)?.cpu.measured_at
  const elapsed = start
    ? Math.round((Date.parse(data.cpu.measured_at) - Date.parse(start)) / 1000)
    : 0
  const cards = Object.entries(gpu.value?.devices ?? {})
  const cores = processor.value?.cores ?? []
  const clocks = cores.flatMap((c) => (c.frequency_mhz == null ? [] : [c.frequency_mhz]))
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
  if (page === 'GPU & Graphics')
    return (
      <div className="hardware">
        {cards.length ? (
          cards.map(([name, g]) => (
            <section className="gpu-panel" key={name}>
              <Detail
                note="Visible clients only. Shared buffers may be counted twice."
                title={'GPU · ' + name + ' · ' + (g.model ?? 'Unknown model')}
                at={gpu.measured_at}
                items={[
                  [g.source, pct(g.usage_percent)],
                  [
                    'Dedicated VRAM',
                    g.integrated
                      ? 'None · Integrated · Uses system RAM'
                      : size(g.vram_used_bytes) + ' used / ' + size(g.vram_total_bytes) + ' total',
                  ],
                  ...(g.integrated
                    ? [
                        [
                          'Vulkan heap · at startup',
                          data.vulkan_heap_bytes.value
                            ? size(data.vulkan_heap_bytes.value) +
                              ' · shared, not guaranteed available'
                            : failure(data.vulkan_heap_bytes.error),
                        ] as [string, string],
                      ]
                    : []),
                  ['Shared RAM · allocated', size(g.shared_bytes)],
                  ['Shared RAM · resident', size(g.resident_bytes)],
                  [
                    'Reserved graphics RAM',
                    size(g.reserved_used_bytes) +
                      ' allocated / ' +
                      size(g.reserved_total_bytes) +
                      ' total',
                  ],
                ]}
              />
              <Chart
                name={'GPU ' + name}
                points={history.map((m) => ({
                  at: m?.cpu.measured_at ?? '',
                  value: m?.gpu.value?.devices[name]?.usage_percent ?? null,
                }))}
              />
            </section>
          ))
        ) : (
          <Detail title="GPU · DRM" at={gpu.measured_at} items={[]} />
        )}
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
  if (page === 'Power & Thermals')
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
  return (
    <div className="hardware">
      <div className="stats">
        <section className="card">
          <Clock />
          <div>
            <h2>Uptime</h2>
            <p>{uptime}</p>
            <BootTime processor={processor} />
          </div>
        </section>
        <section className="card">
          <Gauge />
          <div>
            <h2>Clock speed</h2>
            <p>
              {clocks.length
                ? Math.round(Math.min(...clocks)) + ' – ' + Math.round(Math.max(...clocks)) + ' MHz'
                : 'Unavailable'}
            </p>
          </div>
        </section>
        <section className="card">
          <Cpu />
          <div>
            <h2>Physical cores</h2>
            <p>{processor.value?.physical_cores ?? failure(processor.error)}</p>
          </div>
        </section>
        <section className="card">
          <Cpu />
          <div>
            <h2>Logical CPUs</h2>
            <p>{cores.length || failure(processor.error)}</p>
          </div>
        </section>
      </div>
      <section>
        <div className="section-title">
          <h2>
            <Cpu />
            Logical CPU Threads
          </h2>
          <Timestamp at={processor.measured_at} />
        </div>
        <div className="threads">
          {cores.map((core, index) => {
            const points = history.map((m) => {
              const list = m?.processor.value?.cores
              const reading =
                list?.[index]?.name === core.name
                  ? list[index]
                  : list?.find((c) => c.name === core.name)
              return reading?.usage_percent ?? null
            })
            return (
              <div
                key={core.name}
                className="card thread"
                title={'Policy CPUs · ' + (core.policy_cpus ?? 'unknown')}
              >
                <small>{core.name}</small>
                <strong>{pct(core.usage_percent)}</strong>
                <small>
                  {core.frequency_mhz === null
                    ? 'Unavailable'
                    : Math.round(core.frequency_mhz) + ' MHz'}
                </small>
                <svg aria-hidden viewBox="0 0 60 100" preserveAspectRatio="none">
                  <path
                    stroke="currentColor"
                    strokeWidth="1.4"
                    vectorEffect="non-scaling-stroke"
                    fill="none"
                    d={points
                      .map((v, i) =>
                        v === null
                          ? ''
                          : (points[i - 1] == null ? 'M' : 'L') +
                            (positions[i]! * 0.6) +
                            ' ' +
                            (100 - v),
                      )
                      .join(' ')}
                  />
                </svg>
              </div>
            )
          })}
        </div>
      </section>
      <section className="card">
        <h2>
          <MemoryStick />
          Memory
        </h2>
        <div className="memory">
          <ResourceCard resource="RAM" data={data} history={history} />
          <ResourceCard resource="Swap" data={data} history={history} />
        </div>
        <p>
          Physical RAM · {size(memory.ram.value?.total_bytes)} total ·{' '}
          {size(memory.ram.value?.available_bytes)} available
        </p>
      </section>
      <section className="card">
        <div className="chart-title">
          <h2>
            CPU
            {elapsed && elapsed > 0
              ? ', last ' + elapsed + (elapsed === 1 ? ' second' : ' seconds')
              : ''}
          </h2>
          <span className="reading">{pct(data.cpu.value?.usage_percent ?? null)}</span>
        </div>
        <div style={{ color }}>
          <Chart
            name="CPU"
            points={history.map((m) => ({
              at: m?.cpu.measured_at ?? '',
              value: m?.cpu.value?.usage_percent ?? null,
            }))}
          />
        </div>
      </section>
      <Detail
        title="Memory modules · EDAC"
        at={data.modules.measured_at}
        items={(data.modules.value ?? []).map((d) => [
          d.name,
          (d.kind ?? 'Unknown type') + ' · ' + bytes(d.size_bytes),
        ])}
      />
      <details className="card">
        <summary>CPU model & scaling policies</summary>
        <p>{processor.value?.model ?? failure(processor.error)}</p>
        {cores.map((core) => (
          <p key={core.name}>
            {core.name} · policy CPUs {core.policy_cpus ?? 'unknown'}
          </p>
        ))}
      </details>
    </div>
  )
}
