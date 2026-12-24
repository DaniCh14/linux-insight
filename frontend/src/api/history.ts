import { z } from 'zod'

export const labels = { cpu: 'CPU', ram: 'RAM', swap: 'Swap', disk: 'Root disk' }
const metric = z.enum(['cpu', 'ram', 'swap', 'disk'])
const percent = z.number().nullable()
const rule = z.object({ threshold: z.number(), duration: z.int(), cooldown: z.int() })
const page = z.object({
  retention_days: z.int(),
  configured: z.boolean(),
  available: z.boolean(),
  older: z.int().nullable(),
  rules: z.partialRecord(metric, rule),
  alerts: z.array(z.object({ metric, measured_at: z.iso.datetime({ offset: true }), value: z.number() })).max(20),
  rows: z.array(z.object({
    end_ms: z.int(), gap: z.boolean(), cpu: percent, ram: percent, swap: percent, disk: percent,
  })).max(360),
})

export type HistoryPage = z.infer<typeof page>

export type Period = number | { start: number; end: number }

export async function fetchHistory(period: Period, signal: AbortSignal) {
  const end = typeof period === 'number' ? Date.now() : period.end
  const start = typeof period === 'number' ? end - period : period.start
  const response = await fetch('http://127.0.0.1:8000/api/v1/history/range/' + start + '/' + end, {
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  })
  if (!response.ok) throw new Error('History unavailable')
  return page.parse(await response.json())
}
