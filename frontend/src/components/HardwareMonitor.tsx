import { useId, useState } from 'react'
import { Clock, Cpu, Leaf, Pause, Play, Zap, Info } from 'lucide-react'
import type { History } from '../hooks/useMetrics'
import type { Metrics } from '../types/metrics'
import { BootTime, formatUptime } from './Hardware'
import { Chart, Trace, windowPositions } from './Chart'
import { Timestamp, ResourceCard, bytes, failure } from './Metrics'
import '../styles/monitor.css'
import { StorageNetwork } from './StorageNetwork'

type Snapshot = { data: Metrics; history: History }
type Panel = Snapshot & { seconds: number }
type Core = NonNullable<Metrics['processor']['value']>['cores'][number]
const size = (n?: number | null) => (n == null ? 'Unavailable' : bytes(n))
const pct = (n?: number | null) => (n == null ? 'Unavailable' : n.toFixed(1) + '%')
function mean(values: (number | null)[]) {
  return values.length && !values.includes(null)
    ? values.reduce<number>((sum, n) => sum + n!, 0) / values.length
    : null
}

function windowHistory(history: History, seconds: number) {
  let last = Infinity
  let start = history.length
  const latest = history.at(-1)
  if (!latest) return []
  const end = Date.parse(latest.cpu.measured_at)
  while (start > 0) {
    const sample = history[start - 1]
    if (sample) {
      const time = Date.parse(sample.cpu.measured_at)
      if (time > last || end - time > seconds * 1000) break
      last = time
    }
    start--
  }
  return history.slice(start + (history[start] ? 0 : 1))
}

export function HardwareMonitor({
  data,
  history,
  page,
  status,
  retry,
}: Snapshot & {
  page: 'CPU & RAM' | 'GPU & Graphics' | 'Storage & Disks'
  status: string
  retry?: () => void
}) {
  const cpu = page === 'CPU & RAM'
  const storage = page === 'Storage & Disks'
  const [paused, pause] = useState<Snapshot>()
  const [seconds, setSeconds] = useState(60)
  const current = paused ?? { data, history }
  const panel = { data: current.data, history: windowHistory(current.history, seconds), seconds }
  const processor = panel.data.processor
  return (
    <div className={'monitor ' + (cpu ? 'processor' : storage ? 'storage' : 'graphics')}>
      <header>
        <h1>
          {cpu ? (
            <>
              <Cpu /> CPU &amp; RAM
            </>
          ) : storage ? (
            'Storage & Network'
          ) : (
            'GPU & Graphics'
          )}
        </h1>
        {cpu && (
          <span className="monitor-uptime">
            <Clock size={18} /> Uptime{' '}
            <span>
              {formatUptime(processor.value?.uptime_seconds ?? null).replace(/^0 h /, '')}
            </span>
          </span>
        )}
        <span
          role="status"
          className={status !== 'Live' ? 'offline' : paused ? 'frozen' : 'streaming'}
        >
          {paused ? 'Paused' + (status === 'Live' ? '' : ' · ' + status) : status}
        </span>
        {retry && <button onClick={retry}>Retry</button>}
        {!storage && (
          <select
            aria-label="Chart range"
            value={seconds}
            onChange={(e) => setSeconds(Number(e.target.value))}
          >
            {[60, 30, 15].map((n) => (
              <option key={n} value={n}>
                Last {n} seconds
              </option>
            ))}
          </select>
        )}
        <button
          aria-label={paused ? 'Resume display' : 'Pause display'}
          onClick={() => pause(paused ? undefined : { data, history })}
        >
          {paused ? <Play /> : <Pause />}
        </button>
      </header>
      {storage ? (
        <StorageNetwork data={current.data} />
      ) : cpu ? (
        <Processor {...panel} />
      ) : (
        <Graphics {...panel} />
      )}
    </div>
  )
}

function Spark({
  values,
  positions,
  area = false,
}: {
  values: (number | null)[]
  positions: number[]
  area?: boolean
}) {
  const id = useId()
  const ceiling = Math.max(area ? 1 : 20, ...values.map((n) => n ?? 0)) * (area ? 1.15 : 1)
  return (
    <svg aria-hidden className="spark" viewBox="0 0 100 104" preserveAspectRatio="none">
      {area && (
        <>
          <defs>
            <linearGradient id={id} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".4" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".08" />
            </linearGradient>
          </defs>
          <path
            fill={'url(#' + id + ')'}
            d={values
              .map((v, i) =>
                v == null
                  ? ''
                  : (values[i - 1] == null ? 'M' + positions[i] + ' 104' : '') +
                    ' L' +
                    positions[i] +
                    ' ' +
                    (102 - (v * 100) / ceiling) +
                    (values[i + 1] == null ? ' V104 Z' : ''),
              )
              .join(' ')}
          />
        </>
      )}
      <Trace values={values} positions={positions} ceiling={ceiling} />
    </svg>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="spec">
      <h3>{label}</h3>
      <strong>{value}</strong>
    </div>
  )
}

function Memory({ data }: { data: Metrics }) {
  const { ram, swap } = data.memory
  const used = ram.value ? ram.value.total_bytes - ram.value.available_bytes : null
  const percent =
    ram.value?.total_bytes && used != null ? (used * 100) / ram.value.total_bytes : null
  return (
    <section className="ram">
      <h2>Memory</h2>
      {ram.value ? (
        <>
          <div>
            <strong>{pct(percent)}</strong> {size(used)} / {size(ram.value.total_bytes)}
          </div>
          <div className="bar">
            <i style={{ width: (percent ?? 0) + '%' }} />
          </div>
        </>
      ) : (
        <p>{failure(ram.error)}</p>
      )}
      <Stat label="Available" value={size(ram.value?.available_bytes)} />
      <Stat
        label="Swap"
        value={
          swap.value
            ? size(swap.value.total_bytes - swap.value.available_bytes) +
              ' / ' +
              size(swap.value.total_bytes)
            : failure(swap.error)
        }
      />
    </section>
  )
}

function Processor({ data, history, seconds }: Panel) {
  const info = data.processor.value
  const cores = info?.cores ?? []
  const model = info?.model?.replace(/\(R\)|\(TM\)/gi, '').replace(/^\d+th Gen /, '')
  const is13900H = /Intel Core i9-13900H\b/i.test(model ?? '')
  const hybrid =
    cores.every((c) => c.kind && c.siblings) &&
    cores.some((c) => c.kind === 'P') &&
    cores.some((c) => c.kind === 'E')
  const times = history.map((m) => m?.cpu.measured_at ?? '')
  const positions = windowPositions(times, seconds)
  const readings = history.map(
    (m) => new Map(m?.processor.value?.cores.map((c) => [c.name, c.usage_percent])),
  )
  const groups = (hybrid ? ['P', 'E'] : ['CPU']).map((kind) => {
    const members = cores.filter((c) => !hybrid || c.kind === kind)
    const physical = new Map<string, Core[]>()
    for (const c of members) {
      const key = hybrid ? c.siblings! : c.name
      physical.set(key, [...(physical.get(key) ?? []), c])
    }
    const series = (list: Core[]) =>
      readings.map((row) => mean(list.map((c) => row.get(c.name) ?? null)))
    return { kind, members, physical, series, max: Math.max(...members.map((c) => c.max_mhz ?? 0)) }
  })
  const activity = hybrid
    ? groups[0]!.series(groups[0]!.members)
    : history.map((m) => m?.cpu.value?.usage_percent ?? null)
  const clocks = cores.flatMap((c) => (c.frequency_mhz == null ? [] : [c.frequency_mhz]))
  return (
    <>
      <div className="cpu-layout">
        <section className="specs">
          <img src="/processor.svg" alt="" />
          <h2>{model ?? failure(data.processor.error)}</h2>
          {is13900H && <p>13th Gen&ensp;·&ensp;Raptor Lake-H</p>}
          <Stat label="Physical cores" value={info?.physical_cores ?? 'Unavailable'} />
          <Stat label="Logical CPUs" value={cores.length || 'Unavailable'} />
          {is13900H && (
            <>
              <Stat label="L3 cache" value="24 MB" />
              <Stat label="Base power" value="45 W" />
            </>
          )}
          <Memory data={data} />
        </section>
        <div className="cpu-stats">
          <h2>CPU activity</h2>
          <div className="spread">
            <strong className="big">{pct(data.cpu.value?.usage_percent)}</strong>
            {hybrid && (
              <div className="legend">
                <span>P-cores</span>
                <span>E-cores</span>
              </div>
            )}
          </div>
          <Chart
            key={seconds}
            windowSeconds={seconds}
            name="CPU"
            points={times.map((at, i) => ({ at, value: activity[i] ?? null }))}
            secondary={groups[1]?.series(groups[1].members)}
          />
          <h2 className="core-title">Cores &amp; frequency scaling</h2>
          <div className="core-groups">
            {groups.map(({ kind, members, physical, series, max }) => (
              <section key={kind} className={'cores group-' + kind}>
                {hybrid && (
                  <div>
                    <h2>
                      {kind === 'P' ? (
                        <>
                          <Zap fill="currentColor" />
                          Performance cores
                        </>
                      ) : (
                        <>
                          <Leaf />
                          Efficiency cores
                        </>
                      )}
                    </h2>
                    <div>
                      {physical.size} {physical.size === 1 ? 'core' : 'cores'}&ensp;·&ensp;
                      {members.length} {members.length === 1 ? 'thread' : 'threads'}
                    </div>
                    {max > 0 && <div>Max frequency&ensp;{(max / 1000).toFixed(2)} GHz</div>}
                  </div>
                )}
                {!members.length && <p>{failure(data.processor.error)}</p>}
                <div className="core-list">
                  {Array.from(physical.values(), (list, i) => {
                    const values = series(list)
                    const speed = mean(list.map((c) => c.frequency_mhz))
                    return (
                      <div
                        className="core"
                        key={list[0]!.name}
                        title={list.map((c) => c.name + ' · ' + pct(c.usage_percent)).join(', ')}
                      >
                        <b>{hybrid ? kind + i : list[0]!.name}</b>
                        <Spark values={values} positions={positions} />
                        <span>{values.at(-1) == null ? '—' : pct(values.at(-1))}</span>
                        <span>{speed == null ? '—' : Math.round(speed) + ' MHz'}</span>
                      </div>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
      <details>
        <summary>CPU model &amp; scaling policies</summary>
        <p>
          {info?.model ?? failure(data.processor.error)} · <BootTime processor={data.processor} /> ·{' '}
          <Timestamp at={data.processor.measured_at} />
        </p>
        {!!clocks.length && (
          <p>
            Clock speed&ensp;{Math.round(Math.min(...clocks))} – {Math.round(Math.max(...clocks))}{' '}
            MHz
          </p>
        )}
        {cores.map((c) => (
          <p key={c.name}>
            {c.name} · policy CPUs {c.policy_cpus ?? 'unknown'} · {pct(c.usage_percent)} ·{' '}
            {c.frequency_mhz == null ? 'Unavailable' : Math.round(c.frequency_mhz) + ' MHz'}
          </p>
        ))}
      </details>
      <details>
        <summary>Memory modules &amp; history</summary>
        {data.modules.value?.map((d) => (
          <p key={d.name}>
            {d.name} · {d.kind ?? 'Unknown type'} · {size(d.size_bytes)}
          </p>
        ))}
        {!data.modules.value?.length && <p>Modules · {failure(data.modules.error)}</p>}
        <Timestamp at={data.modules.measured_at} />
        <ResourceCard resource="RAM" data={data} history={history} />
        <ResourceCard resource="Swap" data={data} history={history} />
      </details>
    </>
  )
}

const engines: Record<string, string> = {
  render: 'Render / 3D',
  video: 'Video',
  copy: 'Copy',
  'video-enhance': 'Video enhancement',
  compute: 'Compute',
}
function Graphics({ data, history, seconds }: Panel) {
  const devices = Object.entries(data.gpu.value?.devices ?? {})
  if (!devices.length) return <p>GPU · DRM · {failure(data.gpu.error)}</p>
  return devices.map(([name, g]) => {
    const pci = g.model?.match(/[\da-f]{4}:[\da-f]{4}/i)?.[0].toUpperCase()
    const driver = g.model?.split(' · ')[0]
    const iris = pci === '8086:A7A0'
    const points = history.map((m) => ({
      at: m?.cpu.measured_at ?? '',
      value: m?.gpu.value?.devices[name]?.usage_percent ?? null,
    }))
    const samples = points.flatMap((p, i) =>
      p.value == null || history[i]?.gpu.measured_at === history[i - 1]?.gpu.measured_at
        ? []
        : [p.value],
    )
    const memory = history.map((m) => m?.gpu.value?.devices[name]?.resident_bytes ?? null)
    const available = memory.filter((n) => n != null)
    const rates = Object.entries(g.engine_percent ?? {})
    return (
      <section key={name}>
        <div className="identity">
          <img src="/graphics.svg" alt="" />
          <div>
            <h2>
              {iris ? 'Intel Iris Xe Graphics' : pci ? 'GPU · ' + name : (g.model ?? name)}
              {g.integrated && <small>Integrated</small>}
            </h2>
            <div>
              {[
                iris && 'Raptor Lake-P',
                g.integrated && 'Shared system memory',
                pci && 'PCI ID ' + pci,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
          {pci && driver && !driver.includes(':') && (
            <span>
              Driver&ensp;<b>{driver}</b>
            </span>
          )}
        </div>
        <section className="instrument">
          <div className="spread">
            <h2>
              GPU activity{' '}
              <Info size={18} aria-label={g.source}>
                <title>{g.source}</title>
              </Info>
            </h2>
            <div className="summary">
              Average&ensp;<b>{pct(mean(samples))}</b>
              <span>
                Peak&ensp;<b>{samples.length ? pct(Math.max(...samples)) : 'Unavailable'}</b>
              </span>
            </div>
          </div>
          <strong className="big">
            {g.usage_percent == null ? (
              'Unavailable'
            ) : (
              <>
                {g.usage_percent.toFixed(1)}
                <small> %</small>
              </>
            )}
          </strong>
          <Chart key={seconds} name={'GPU ' + name} points={points} area windowSeconds={seconds} />
        </section>
        <div className="gpu-bottom">
          <section className="instrument">
            <h2>
              Shared memory{' '}
              <Info size={18} aria-label="Visible clients only">
                <title>Visible clients only. Shared buffers may be counted twice.</title>
              </Info>
            </h2>
            <div>
              <strong>{size(g.resident_bytes)}</strong>&ensp;resident
            </div>
            <Spark
              area
              values={memory}
              positions={windowPositions(
                points.map((p) => p.at),
                seconds,
              )}
            />
            <Stat
              label={'Peak Usage (' + seconds + 's)'}
              value={available.length ? size(Math.max(...available)) : 'Unavailable'}
            />
          </section>
          <section className="instrument">
            <h2>GPU engines</h2>
            {!rates.length && <p>Engine activity unavailable</p>}
            {rates.map(([key, n]) => (
              <div key={key} className="engine">
                <span>{engines[key] ?? key}</span>
                <div className="bar">
                  <i style={{ width: n + '%', minWidth: n > 0 ? 3 : 0 }} />
                </div>
                {pct(n)}
              </div>
            ))}
          </section>
        </div>
        <details>
          <summary>Graphics memory &amp; source · {name}</summary>
          <p>
            {g.source} · <Timestamp at={data.gpu.measured_at} />
          </p>
          <p>Visible clients only. Shared buffers may be counted twice.</p>
          <Stat
            label="Dedicated VRAM"
            value={
              g.integrated
                ? 'None · Integrated · Uses system RAM'
                : size(g.vram_used_bytes) + ' used / ' + size(g.vram_total_bytes) + ' total'
            }
          />
          {g.integrated && (
            <Stat
              label="Vulkan heap · at startup"
              value={
                data.vulkan_heap_bytes.value
                  ? size(data.vulkan_heap_bytes.value) + ' · shared, not guaranteed available'
                  : failure(data.vulkan_heap_bytes.error)
              }
            />
          )}
          <Stat label="Shared RAM · allocated" value={size(g.shared_bytes)} />
          <Stat
            label="Reserved graphics RAM"
            value={
              size(g.reserved_used_bytes) +
              ' allocated / ' +
              size(g.reserved_total_bytes) +
              ' total'
            }
          />
        </details>
      </section>
    )
  })
}
