import type { Metrics } from '../types/metrics'
import { Timestamp, bytes, rate, failure } from './Metrics'

const pct = (v: number | null) => (v === null ? 'Unavailable' : v.toFixed(1) + '%')
const size = (v: number | null | undefined) => (v == null ? 'Unavailable' : bytes(v))
function Detail({ title, at, items }: { title: string; at: string; items: [string, string][] }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <Timestamp at={at} />
      {items.length ? (
        items.map(([name, value], index) => (
          <div className="pair" key={index}>
            <span>{name}</span>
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

export function Hardware({ data }: { data: Metrics }) {
  const { processor, gpu, sensors, batteries, memory, drives, network } = data
  const seconds = processor.value?.uptime_seconds
  const uptime =
    seconds == null
      ? 'Unavailable'
      : Math.floor(seconds / 86400) +
        'd ' +
        Math.floor((seconds / 3600) % 24) +
        'h ' +
        Math.floor((seconds / 60) % 60) +
        'm'
  const cards = Object.entries(gpu.value?.devices ?? {})
  return (
    <div className="panels">
      <Detail
        title="System"
        at={processor.measured_at}
        items={[
          ['CPU', processor.value?.model ?? failure(processor.error)],
          ['Uptime', uptime],
          ['Logical CPUs', String(processor.value?.cores.length || 'Unavailable')],
        ]}
      />
      <Detail
        title="Memory · Linux meminfo"
        at={memory.ram.measured_at}
        items={[
          ['Physical RAM', size(memory.ram.value?.total_bytes)],
          ['Available', size(memory.ram.value?.available_bytes)],
        ]}
      />
      <Detail
        title="Logical CPUs · scaling policy"
        at={processor.measured_at}
        items={(processor.value?.cores ?? []).map((core) => [
          core.name + ' · policy CPUs ' + (core.policy_cpus ?? 'unknown'),
          pct(core.usage_percent) +
            ' · ' +
            (core.frequency_mhz === null ? 'Unavailable' : core.frequency_mhz + ' MHz'),
        ])}
      />
      <div className="stack">
        {cards.length ? (
          cards.map(([name, g]) => (
            <Detail
              key={name}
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
                          ? size(data.vulkan_heap_bytes.value) + ' · shared, not guaranteed available'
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
                [
                  'Memory source',
                  'DRM / sysfs · visible clients only. Shared buffers may be counted twice.',
                ],
              ]}
            />
          ))
        ) : (
          <Detail title="GPU · DRM" at={gpu.measured_at} items={[]} />
        )}
        <Detail
          title="Battery · sysfs"
          at={batteries.measured_at}
          items={(batteries.value ?? []).map((b) => [
            b.name,
            'Charge ' + pct(b.charge_percent) + ' · Health ' + pct(b.health_percent),
          ])}
        />
        {(['°C', 'RPM'] as const).map((unit) => (
          <Detail
            key={unit}
            title={(unit === 'RPM' ? 'Fans' : 'Temperatures') + ' · hwmon'}
            at={sensors.measured_at}
            items={(sensors.value ?? [])
              .filter((s) => s.unit === unit)
              .map((s) => [s.name, s.value === null ? 'Unavailable' : s.value + ' ' + unit])}
          />
        ))}
      </div>
      <Detail
        title="Memory modules · EDAC"
        at={data.modules.measured_at}
        items={(data.modules.value ?? []).map((d) => [
          d.name,
          (d.kind ?? 'Unknown type') + ' · ' + bytes(d.size_bytes),
        ])}
      />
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
}
