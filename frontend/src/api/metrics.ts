import { metrics } from '../types/metrics'

export async function readMetrics(signal: AbortSignal) {
  const response = await fetch('/api/v1/metrics', {
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  })
  if (!response.ok) throw new Error('Metrics request failed')
  return metrics.parse(await response.json())
}
