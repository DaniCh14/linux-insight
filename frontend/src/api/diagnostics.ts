import { z } from 'zod'

export const messages = {
  ok: 'Answer received',
  disabled: 'AI is off. Turn on Enable AI to ask a question.',
  changed: 'The model changed in another view. Refresh models before asking again.',
  unconfigured: 'Check the local model with ollama list and verify the backend Ollama settings.',
  sensitive: 'Question blocked locally. Remove sensitive details, commands or pasted logs and try again.',
  busy: 'Another diagnosis is running. Try again shortly.',
  failed: 'Ollama could not answer. Check that it is running locally. Monitoring continues.',
  partial: 'Incomplete evidence. Check missing sources in the dashboard.',
  budget: 'Request limit reached. Only partial results are available.',
}

const schema = z.object({
  status: z.enum(Object.keys(messages) as (keyof typeof messages)[]),
  events: z.array(z.object({
    name: z.string().regex(/^get_[a-z_]+$/),
    outcome: z.enum(['ok', 'cached', 'unavailable', 'invalid', 'timeout', 'interrupted']),
    evidence: z.string(),
  })).max(5),
  answer: z.string().min(1).max(8000).nullable(),
})
export type Report = z.infer<typeof schema>

export type Turn = { question: string; answer: string }

export async function diagnose(question: string, model: string, signal: AbortSignal, history: Turn[]) {
  const response = await fetch('http://127.0.0.1:8000/api/v1/chat', {
    method: 'POST',
    redirect: 'error',
    body: JSON.stringify({ question, model, history }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(95000)]),
  })
  if (!response.ok) throw new Error('Request rejected')
  return schema.parse(await response.json())
}

const settings = z.object({
  enabled: z.boolean(),
  model: z.string().max(192),
  models: z.array(z.string().max(192)).max(256),
  status: z.enum(['off', 'ready', 'tested', 'missing', 'offline', 'incompatible', 'save_failed']),
})

export type AIState = z.infer<typeof settings>
export type AICommand =
  | { action: 'read' | 'refresh' | 'test' }
  | { action: 'enable'; enabled: boolean }
  | { action: 'select'; model: string }

export async function aiSettings(command: AICommand, signal: AbortSignal) {
  const response = await fetch('http://127.0.0.1:8000/api/v1/ai/settings', {
    method: 'POST',
    redirect: 'error',
    body: JSON.stringify(command),
    signal: AbortSignal.any([signal, AbortSignal.timeout(16000)]),
  })
  if (!response.ok) throw new Error('Settings unavailable')
  return settings.parse(await response.json())
}
