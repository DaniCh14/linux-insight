import { z } from 'zod'

const count = z.number().nonnegative()
const status = z.enum(['ok', 'warming_up', 'counter_reset', 'invalid_interval'])
const capacity = z.object({ total_bytes: count, available_bytes: count })
const networkInterface = z.object({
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

export const metrics = z.object({
  cpu: sample(z.object({
    busy_seconds: count,
    idle_seconds: count,
    usage_percent: count.max(100).nullable(),
    status,
  })),
  memory: z.object({ ram: sample(capacity), swap: sample(capacity) }),
  disk: sample(capacity.extend({ used_bytes: count })),
  network: sample(z.object({ interfaces: z.record(z.string(), networkInterface) })),
})

export type Metrics = z.infer<typeof metrics>
export type RateStatus = z.infer<typeof status>
