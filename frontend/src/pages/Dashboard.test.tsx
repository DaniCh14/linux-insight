import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Metrics } from '../types/metrics'
import { append, type History } from '../hooks/useMetrics'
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

const sockets: Socket[] = []
class Socket {
  onmessage?: (message: { data: string }) => void
  onclose?: () => void
  close = vi.fn()
  constructor() {
    sockets.push(this)
  }
  sendSample(value: unknown) {
    act(() => this.onmessage?.({ data: JSON.stringify(value) }))
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  sockets.length = 0
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('loads a snapshot, preserving zeros, reserved disk space and UTC times', () => {
  render(<Dashboard />)
  expect(screen.getByText('Loading measurements…')).toBeTruthy()
  sockets[0]!.sendSample(snapshot)
  expect(screen.getByText(/Live ·/)).toBeTruthy()
  for (const text of ['0.0', '1 KiB of 4 KiB used', 'No capacity configured',
    '512 B of 1 KiB used', 'test0', '1 KiB/s', '0 B/s']) {
    expect(screen.getByText(text)).toBeTruthy()
  }
  expect(screen.getAllByText('10:20:30 UTC')).toHaveLength(5)
})

test('isolates failed sources and explains missing rates', () => {
  const partial = structuredClone(snapshot)
  partial.memory.swap = { measured_at, value: null, error: 'access_denied' }
  partial.disk = { measured_at, value: null, error: 'unavailable' }
  Object.assign(partial.cpu.value!, { status: 'counter_reset', usage_percent: null })
  render(<Dashboard />)
  sockets[0]!.sendSample(partial)
  expect(screen.getByText('Access denied')).toBeTruthy()
  expect(screen.getByText('Unavailable')).toBeTruthy()
  expect(screen.getByText('Counter reset')).toBeTruthy()
  expect(screen.getByText('test0')).toBeTruthy()
})

function advance(ms: number) {
  act(() => { vi.advanceTimersByTime(ms) })
}

function next(second: number) {
  const sample = structuredClone(snapshot)
  sample.cpu.measured_at = new Date(Date.parse(measured_at) + second * 1000).toISOString()
  return sample
}

test('retries automatically with backoff and displays gaps after invalid data', () => {
  render(<Dashboard />)
  act(() => sockets[0]!.onclose?.())
  expect(screen.getByText(/Local API unavailable/)).toBeTruthy()
  advance(1000)
  act(() => sockets[1]!.onclose?.())
  advance(1999)
  expect(sockets).toHaveLength(2)
  advance(1)
  sockets[2]!.sendSample(snapshot)
  sockets[2]!.sendSample({})
  expect(screen.getByText(/Showing stale data/)).toBeTruthy()
  expect(screen.getByText('test0')).toBeTruthy()
  advance(1000)
  sockets[3]!.sendSample(next(1))
  expect(screen.getByText(/Live ·/)).toBeTruthy()
  expect(screen.getByRole('img', { name: /CPU usage.*0.0, gap, 0.0/ })).toBeTruthy()
})

test('reports warm-up and replaces silent connections with a single retry', () => {
  const initial = structuredClone(snapshot)
  Object.assign(initial.cpu.value!, { status: 'warming_up', usage_percent: null })
  const { unmount } = render(<Dashboard />)
  sockets[0]!.sendSample(initial)
  expect(screen.getByText('Warming up')).toBeTruthy()
  advance(5000)
  expect(screen.getByText(/Stale data/)).toBeTruthy()
  expect(sockets[0]!.close).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByText('Refresh'))
  advance(1000)
  expect(sockets).toHaveLength(2)
  unmount()
  expect(sockets[1]!.close).toHaveBeenCalledOnce()
  advance(60000)
  expect(sockets).toHaveLength(2)
})

test('bounds history, ignores duplicates and marks missing intervals', () => {
  let history: History = []
  for (let i = 0; i < 80; i++) history = append(history, next(i), false)
  expect(history).toHaveLength(60)
  expect(history[0]).toEqual(next(20))
  expect(append(history, next(79), false)).toBe(history)
  history = append(history, next(82), false)
  expect(history).toHaveLength(60)
  expect(history.at(-2)).toBeNull()
})

test('cancels a scheduled retry on unmount', () => {
  const { unmount } = render(<Dashboard />)
  advance(5000)
  expect(screen.getByText('Retry')).toBeTruthy()
  unmount()
  advance(60000)
  expect(sockets).toHaveLength(1)
})
