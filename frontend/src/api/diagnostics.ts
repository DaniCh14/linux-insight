import { z } from 'zod'

export const geminiModels = new Map([
  ['gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite (Google Cloud)'],
  ['gemini-helium', 'Gemini Helium (Google Cloud)'],
])

export const messages = {
  ok: 'Answer received',
  disabled: 'AI is off. Turn on Enable AI to ask a question.',
  changed: 'The model changed in another view. Refresh models before asking again.',
  unconfigured: 'Check the selected model and backend settings.',
  sensitive: 'Question blocked locally. Remove sensitive details, commands or pasted logs and try again.',
  busy: 'Another diagnosis is running. Try again shortly.',
  output_limit: 'The model reached its output limit. Ask for a shorter answer.',
  rate_limited: 'The model reached a request or quota limit. Try again later or choose another model.',
  provider_busy: 'The model service is temporarily unavailable. Try again shortly.',
  timed_out: 'The connection to the model timed out. Try again.',
  failed: 'The model could not answer. Test the connection and try again. Monitoring continues.',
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

const streamType = 'application/x-ndjson'
const streamEvent = z.union([schema, z.object({ delta: z.string().min(1) })])

async function readStream(body: ReadableStream<Uint8Array>, onText: (text: string) => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = ''
  let answer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) throw new Error('Missing final report')
      const lines = (buffer + decoder.decode(value, { stream: true })).split('\n')
      buffer = lines.pop() ?? ''
      if (buffer.length > 131072) throw new Error('Oversized event')
      for (const line of lines) {
        const event = streamEvent.parse(JSON.parse(line))
        if ('status' in event) return event
        answer += event.delta
        if (answer.length > 16000) throw new Error('Oversized answer')
        onText(answer)
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

export async function diagnose(
  question: string, model: string, signal: AbortSignal, history: Turn[], onText: (text: string) => void,
) {
  const response = await fetch('http://127.0.0.1:8000/api/v1/chat', {
    method: 'POST',
    redirect: 'error',
    headers: { Accept: streamType },
    body: JSON.stringify({ question, model, history }),
    signal,
  })
  if (!response.ok) throw new Error('Request rejected')
  if (response.headers.get('content-type')?.startsWith(streamType) && response.body) {
    return readStream(response.body, onText)
  }
  return schema.parse(await response.json())
}

const settings = z.object({
  enabled: z.boolean(),
  model: z.string().max(192),
  levels: z.array(z.string()).default([]),
  reasoning: z.record(z.string(), z.string()).default({}),
  models: z.array(z.string().max(192)).max(256 + geminiModels.size),
  status: z.enum(['off', 'ready', 'tested', 'missing', 'offline', 'incompatible', 'save_failed', 'key_missing']),
})

export type AIState = z.infer<typeof settings>
export type AICommand =
  | { action: 'read' | 'refresh' | 'test' }
  | { action: 'enable'; enabled: boolean }
  | { action: 'select'; model: string; level?: string }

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
