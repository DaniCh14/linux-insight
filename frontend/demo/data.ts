import type { HistoryPage, Period } from '../src/api/history'
import type { Query, Result } from '../src/api/services'
import type { Metrics } from '../src/types/metrics'

const MiB = 2 ** 20
const GiB = 2 ** 30
const epoch = Date.now()
const seed = Math.random() * 1000

// Derive each reading from its time so revisiting a range keeps the same shape.
function usage(ms: number) {
  const t = Math.floor(ms / 1000) + seed
  return {
    cpu: 38 + 17 * Math.sin(t / 5) + 10 * Math.sin(t / 2) + 6 * Math.cos(t * 27),
    ram: 52 + 6 * Math.sin(t / 11) + 2 * Math.cos(t / 3),
    swap: 4 + Math.sin(t / 16),
    disk: 63 + 0.2 * Math.sin(t / 420),
  }
}

export function snapshot(ms: number): Metrics {
  const sample = <T>(value: T) => ({ measured_at: new Date(ms).toISOString(), value, error: null })
  const { cpu, ram, swap, disk } = usage(ms)
  const capacity = (size: number, percent: number) => ({
    total_bytes: size * GiB, available_bytes: Math.round(size * GiB * (1 - percent / 100)),
  })
  const uptime = Math.max(0, 14320 + Math.floor((ms - epoch) / 1000))
  const cores = Array.from({ length: 8 }, (_, i) => ({
    name: 'cpu' + i, policy_cpus: String(i), max_mhz: 4800,
    usage_percent: cpu + Math.min(cpu / 4, 4) * (i - 3.5) * Math.sin(ms / 3000 + Math.min(i, 7 - i)),
    frequency_mhz: Math.round(1600 + cpu * 34 + i * 40),
  }))
  const rows = ['Firefox', 'Code', 'Blender', 'Spotify', 'Terminal', 'systemd', 'PipeWire', 'Xorg']
    .map((name, i) => ({
      name, application: name, executable: name.toLowerCase(), owned: i < 5,
      pid: 1031 + 117 * i, start: 410 + i, rss_bytes: Math.round(1850 * MiB / (i + 1)),
      cpu_percent: cpu / (i + 1),
    }))
  const temperature = Math.round(41 + cpu * 0.47)
  const sensor = (name: string, value: number) => ({ name, value, unit: '°C' as const })
  const gpu = 36 + 21 * Math.sin(ms / 8000) + 9 * Math.sin(ms / 1200)
  return {
    processor: sample({ model: 'AMD Ryzen 7 7840U', physical_cores: 8, uptime_seconds: uptime, cores }),
    cpu: sample({ busy_seconds: uptime * 3, idle_seconds: uptime * 5, usage_percent: cpu, status: 'ok' }),
    memory: { ram: sample(capacity(32, ram)), swap: sample(capacity(8, swap)) },
    modules: sample(['DIMM A', 'DIMM B'].map(name => ({ name, kind: 'DDR5', size_bytes: 16 * GiB }))),
    processes: sample({ rows }),
    batteries: sample([{ name: 'BAT0', charge_percent: 84, health_percent: 96 }]),
    sensors: sample([
      sensor('k10temp · Tctl', temperature),
      ...cores.map((_, i) => sensor('k10temp · Core ' + i, temperature - 2 - i)),
      sensor('amdgpu · Edge', Math.round(39 + gpu / 3)), sensor('nvme · Composite', 38),
      sensor('acpitz · Motherboard', 36), { name: 'Fan 1', unit: 'RPM', value: 2450 },
    ]),
    vulkan_heap_bytes: sample(16 * GiB),
    gpu: sample({ devices: { card0: {
      model: 'AMD Radeon 780M', integrated: true, source: 'amdgpu', usage_percent: gpu,
      resident_bytes: 810 * MiB, shared_bytes: 16 * GiB, reserved_used_bytes: 310 * MiB,
      reserved_total_bytes: 512 * MiB, vram_used_bytes: null, vram_total_bytes: null,
      engine_percent: { Render: gpu, Video: gpu / 3, Copy: gpu / 5 },
    } } }),
    disk: sample({ ...capacity(930, disk), used_bytes: Math.round(930 * GiB * disk / 100) }),
    drives: sample({ devices: { nvme0n1: {
      model: 'NVMe SSD 1 TB', capacity_bytes: 1e12, read_bps: cpu * MiB, write_bps: cpu * MiB / 4, status: 'ok',
    } } }),
    network: sample({ interfaces: { wlan0: {
      connected: true, wireless: true, model: 'Wi-Fi 6E', speed_bits_per_second: 1200e6,
      received_bytes: uptime * MiB, sent_bytes: uptime * MiB / 4,
      received_bytes_per_second: cpu * MiB / 6, sent_bytes_per_second: cpu * MiB / 38, status: 'ok',
    } } }),
  }
}

export function subscribe(emit: (data: Metrics) => void) {
  const now = Date.now()
  for (let i = 59; i >= 0; i--) emit(snapshot(now - i * 1000))
  const timer = setInterval(() => emit(snapshot(Date.now())), 1000)
  return () => clearInterval(timer)
}

export const labels = { cpu: 'CPU', ram: 'RAM', swap: 'Swap', disk: 'Root disk' }
export async function fetchHistory(period: Period): Promise<HistoryPage> {
  const end = typeof period === 'number' ? Date.now() : period.end
  const start = typeof period === 'number' ? end - period : period.start
  const count = Math.max(1, Math.min(360, Math.floor((end - start) / 10000)))
  return {
    configured: true, available: true, retention_days: 31, older: null, alerts: [],
    rules: { cpu: { threshold: 85, duration: 30, cooldown: 300 } },
    rows: Array.from({ length: count }, (_, i) => {
      const end_ms = Math.round(start + (i + 1) * (end - start) / count)
      return { end_ms, gap: false, ...usage(end_ms) }
    }),
  }
}

export const messages = { ok: 'Completed', protected: 'Read-only demo' }
export async function inspect(query: Query | string | null): Promise<Result> {
  const units = ['NetworkManager', 'bluetooth', 'cups', 'systemd-journald', 'cron'].map(name => ({
    name: name + '.service', description: name, startup: 'enabled', control: false,
    state: 'active', sub: 'running',
  }))
  const detail = typeof query === 'string' ? {
    pid: 720 + units.findIndex(unit => unit.name === query), memory_bytes: 22 * MiB,
    uptime_seconds: 14000, fragment: '/usr/lib/systemd/system/' + query, preset: 'enabled',
    service_type: 'simple', state: 'active', startup: 'enabled',
  } : null
  return { status: 'ok', units, detail, entries: [], truncated: false, limited: false }
}
export async function control() { return { status: 'protected' } }
export async function stop() { return { message: 'Read-only demo. No process was stopped.', pending: false } }
export async function windowMatches() { return [] }
