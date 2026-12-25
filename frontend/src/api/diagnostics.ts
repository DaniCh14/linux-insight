import { z } from 'zod'

export const messages = {
  ok: 'Diagnosis complete',
  disabled: 'AI is off. Enable optional diagnostics in the backend to ask a question.',
  unconfigured: 'Check the local model with ollama list and verify the backend Ollama settings.',
  unsupported: 'No supported topic detected. Try CPU, RAM, disk, network or services.',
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
  answer: z.object({
    hypothesis: z.string(),
    missing: z.string(),
    next_check: z.string(),
  }).nullable(),
})
export type Report = z.infer<typeof schema>

export async function diagnose(question: string, signal: AbortSignal) {
  const response = await fetch('http://127.0.0.1:8000/api/v1/chat', {
    method: 'POST',
    redirect: 'error',
    body: JSON.stringify({ question }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(95000)]),
  })
  if (!response.ok) throw new Error('Request rejected')
  return schema.parse(await response.json())
}
