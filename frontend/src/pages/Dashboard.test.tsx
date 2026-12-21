import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Metrics } from '../types/metrics'
import { Dashboard } from './Dashboard'

const measured_at = '2026-01-01T10:20:30Z'
const ok = { measured_at, error: null }
const snapshot: Metrics = {
  cpu: { ...ok, value: { busy_seconds: 10, idle_seconds: 20, usage_percent: 0, status: 'ok' } },
  memory: {
    ram: { ...ok, value: { total_bytes: 4096, available_bytes: 3072 } },
    swap: { ...ok, value: { total_bytes: 0, available_bytes: 0 } },
  },
  disk: { ...ok, value: { total_bytes: 1024, available_bytes: 256, used_bytes: 512 } },
  network: { ...ok, value: { interfaces: {
    test0: { received_bytes: 2048, sent_bytes: 0, received_bytes_per_second: 1024,
      sent_bytes_per_second: 0, status: 'ok' },
  } } },
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('loads a snapshot, preserving zeros, reserved disk space and UTC times', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(snapshot)))
  render(<Dashboard />)
  expect(screen.getByText('Loading measurements…')).toBeTruthy()
  await screen.findByText('Snapshot ready')
  for (const text of ['0.0', '1 KiB of 4 KiB used', 'No capacity configured',
    '512 B of 1 KiB used', 'test0', '1 KiB/s', '0 B/s']) {
    expect(screen.getByText(text)).toBeTruthy()
  }
  expect(screen.getAllByText('10:20:30 UTC')).toHaveLength(5)
})

test('isolates failed sources and explains missing rates', async () => {
  const partial = structuredClone(snapshot)
  partial.memory.swap = { measured_at, value: null, error: 'access_denied' }
  partial.disk = { measured_at, value: null, error: 'unavailable' }
  Object.assign(partial.cpu.value!, { status: 'counter_reset', usage_percent: null })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(partial)))
  render(<Dashboard />)
  await screen.findByText('Access denied')
  expect(screen.getByText('Unavailable')).toBeTruthy()
  expect(screen.getByText('Counter reset')).toBeTruthy()
  expect(screen.getByText('test0')).toBeTruthy()
})

test('retries after disconnection and keeps stale data on invalid responses', async () => {
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(Response.json(snapshot)).mockResolvedValueOnce(Response.json({}))
  vi.stubGlobal('fetch', fetchMock)
  render(<Dashboard />)
  fireEvent.click(await screen.findByText('Retry'))
  await screen.findByText('Snapshot ready')
  fireEvent.click(screen.getByText('Refresh'))
  await screen.findByText('Disconnected · Showing stale data')
  expect(screen.getByText('test0')).toBeTruthy()
})

test('takes one follow-up reading for warm-up and marks aging data stale', async () => {
  vi.useFakeTimers()
  const initial = structuredClone(snapshot)
  Object.assign(initial.cpu.value!, { status: 'warming_up', usage_percent: null })
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(initial))
    .mockResolvedValueOnce(Response.json(snapshot))
  vi.stubGlobal('fetch', fetchMock)
  const { unmount } = render(<Dashboard />)
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(screen.getByText('Warming up')).toBeTruthy()
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(screen.getByText('Snapshot ready')).toBeTruthy()
  await act(() => vi.advanceTimersByTimeAsync(30000))
  expect(screen.getByText(/Stale snapshot/)).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  unmount()
})

test('aborts pending HTTP work on unmount', () => {
  const fetchMock = vi.fn().mockReturnValue(new Promise(() => {}))
  vi.stubGlobal('fetch', fetchMock)
  const { unmount } = render(<Dashboard />)
  unmount()
  expect(fetchMock.mock.calls[0]?.[1].signal.aborted).toBe(true)
})
