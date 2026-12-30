import { expect, it, vi } from 'vitest'
import { metrics } from '../src/types/metrics'
import { fetchHistory, snapshot, subscribe } from './data'

it('generates valid samples and repeatable history for the same time range', async () => {
  const end = Date.now()
  const range = { start: end - 86400000, end }
  const { rows } = await fetchHistory(range)
  expect(rows).toHaveLength(360)
  expect(rows).toEqual((await fetchHistory(range)).rows)
  for (const row of rows) {
    const data = metrics.parse(snapshot(row.end_ms))
    expect(data.cpu.value?.usage_percent).toBe(row.cpu)
  }
})

it('fills one minute, ticks once a second and stops on unsubscribe', () => {
  vi.useFakeTimers()
  try {
    const emit = vi.fn()
    const close = subscribe(emit)
    expect(emit).toHaveBeenCalledTimes(60)
    vi.advanceTimersByTime(2000)
    close()
    vi.advanceTimersByTime(2000)
    expect(emit).toHaveBeenCalledTimes(62)
  } finally {
    vi.useRealTimers()
  }
})
