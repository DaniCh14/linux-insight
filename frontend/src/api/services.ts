import { z } from 'zod'

export const messages = {
  ok: 'Completed',
  denied: 'Access denied. Check local account and permissions.',
  invalid: 'Invalid request. Check the service and time range.',
  protected: 'This service is protected.',
  timeout: 'Request timed out. Check the current state before retrying.',
  auth_required: 'Authentication required. Check the desktop Polkit agent.',
  unavailable: 'Source unavailable.',
  busy: 'Another request is running. Try again shortly.',
  failed: 'Service operation failed.',
  too_large: 'Output limit exceeded. Narrow the request.',
}

const result = z.object({
  status: z.enum(Object.keys(messages) as (keyof typeof messages)[]),
  limited: z.boolean(),
  truncated: z.boolean(),
  detail: z
    .object({
      pid: z.int().positive().nullable(),
      memory_bytes: z.int().nonnegative().nullable(),
      uptime_seconds: z.int().nonnegative().nullable(),
      fragment: z.string().nullable(),
      preset: z.string().nullable(),
      service_type: z.string().nullable(),
      state: z.string(),
      startup: z.string().nullable(),
    })
    .nullish(),
  units: z
    .array(
      z.object({
        name: z.string(),
        state: z.string(),
        sub: z.string(),
        description: z.string(),
        startup: z.string(),
        control: z.boolean(),
      }),
    )
    .max(2000),
  entries: z
    .array(
      z.object({
        at: z.int(),
        priority: z.int().min(0).max(7),
        service: z.string(),
        summary: z.string(),
      }),
    )
    .max(200),
})
export type Result = z.infer<typeof result>
export type Unit = Result['units'][number]
export type Query = { start: number; end: number; service?: string; priority?: number }
export type Action = 'start' | 'stop' | 'restart'

async function request(path: string, body: object, signal: AbortSignal) {
  const response = await fetch('http://127.0.0.1:8000/api/v1/' + path, {
    method: 'POST',
    redirect: 'error',
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) throw new Error('Request failed')
  return result.parse(await response.json())
}

export function inspect(query: Query | string | null, signal: AbortSignal) {
  return request(
    query && typeof query !== 'string' ? 'logs' : 'services',
    typeof query === 'string' ? { name: query } : (query ?? {}),
    AbortSignal.any([signal, AbortSignal.timeout(9000)]),
  )
}

export function control(name: string, action: Action) {
  return request('services/control', { name, action, confirmed: true }, AbortSignal.timeout(68000))
}
