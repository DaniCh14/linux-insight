import { z } from 'zod'

const count = z.number().nonnegative()
const status = z.enum(['ok', 'warming_up', 'counter_reset', 'invalid_interval'])
const capacity = z.object({ total_bytes: count, available_bytes: count })
const networkInterface = z.object({
  connected: z.boolean().nullish(),
  wireless: z.boolean().optional(),
  speed_bits_per_second: count.nullable(),
  model: z.string().nullable(),
  received_bytes: count,
  sent_bytes: count,
  received_bytes_per_second: count.nullable(),
  sent_bytes_per_second: count.nullable(),
  status,
})

function sample<T extends z.ZodType>(value: T) {
  const measured_at = z.iso.datetime({ offset: true })
  return z.union([
    z.object({ measured_at, value, error: z.null() }),
    z.object({ measured_at, value: z.null(), error: z.enum(['access_denied', 'unavailable']) }),
  ])
}

const number = count.nullable()
const model = z.string().nullable()
const name = z.string()
const processRow = z.object({
  application: model,
  executable: model,
  name,
  pid: count,
  start: count,
  owned: z.boolean(),
  rss_bytes: count,
  cpu_percent: number,
})
export type ProcessRow = z.infer<typeof processRow>
export const metrics = z.object({
  vulkan_heap_bytes: sample(count),
  modules: sample(z.array(z.object({ name, kind: model, size_bytes: count }))),
  processes: sample(z.object({ rows: z.array(processRow) })),
  processor: sample(
    z.object({
      model,
      uptime_seconds: number,
      booted_at: z.iso.datetime({ offset: true }).nullish(),
      uptime_source: z.enum(['timesync', 'kernel']).nullish(),
      physical_cores: z.int().positive().nullish(),
      cores: z.array(
        z.object({
          name,
          siblings: model.optional(),
          kind: z.enum(['P', 'E']).nullish(),
          max_mhz: number.optional(),
          usage_percent: number,
          frequency_mhz: number,
          policy_cpus: model,
        }),
      ),
    }),
  ),
  batteries: sample(z.array(z.object({ name, charge_percent: number, health_percent: number }))),
  sensors: sample(
    z.array(z.object({ name, unit: z.enum(['°C', 'RPM']), value: z.number().nullable() })),
  ),
  gpu: sample(
    z.object({
      devices: z.record(
        name,
        z.object({
          model,
          engine_percent: z.record(name, count).optional(),
          integrated: z.boolean(),
          source: name,
          resident_bytes: number,
          reserved_used_bytes: number,
          reserved_total_bytes: number,
          usage_percent: number,
          shared_bytes: number,
          vram_used_bytes: number,
          vram_total_bytes: number,
        }),
      ),
    }),
  ),
  drives: sample(
    z.object({
      devices: z.record(name, z.object({ model, capacity_bytes: count.nullish(), read_bps: number, write_bps: number, status })),
    }),
  ),
  cpu: sample(
    z.object({
      busy_seconds: count,
      idle_seconds: count,
      usage_percent: count.max(100).nullable(),
      status,
    }),
  ),
  memory: z.object({ ram: sample(capacity), swap: sample(capacity) }),
  disk: sample(capacity.extend({ used_bytes: count })),
  network: sample(z.object({ interfaces: z.record(z.string(), networkInterface) })),
})

export type Metrics = z.infer<typeof metrics>
export type RateStatus = z.infer<typeof status>
