import { within, act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Metrics } from '../types/metrics'
import { append, type History } from '../hooks/useMetrics'
import { Dashboard } from './Dashboard'
import { timePositions } from '../components/Chart'

vi.mock('../hooks/useHistory', () => ({
  useHistory: () => ({ data: { alerts: [{}, {}] }, failed: false }),
}))

const measured_at = '2026-01-01T10:20:30Z'
const ok = { measured_at, error: null }
const absent = { measured_at, error: 'unavailable' as const, value: null }
const snapshot: Metrics = {
  vulkan_heap_bytes: absent,
  modules: absent,
  processes: absent,
  processor: absent,
  gpu: absent,
  sensors: absent,
  batteries: absent,
  drives: absent,
  cpu: { ...ok, value: { busy_seconds: 10, idle_seconds: 20, usage_percent: 0, status: 'ok' } },
  memory: {
    ram: { ...ok, value: { total_bytes: 4096, available_bytes: 3072 } },
    swap: { ...ok, value: { total_bytes: 0, available_bytes: 0 } },
  },
  disk: { ...ok, value: { total_bytes: 1024, available_bytes: 256, used_bytes: 512 } },
  network: {
    ...ok,
    value: {
      interfaces: {
        test0: {
          model: null,
          speed_bits_per_second: 100000000,
          received_bytes: 2048,
          sent_bytes: 0,
          received_bytes_per_second: 1024,
          sent_bytes_per_second: 0,
          status: 'ok',
        },
      },
    },
  },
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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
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
  for (const text of [
    '0.0',
    '1 of 4 KiB',
    'No capacity configured',
    '512 B of 1 KiB',
    'test0',
    '1 KiB/s',
    '0 B/s',
  ]) {
    expect(screen.getAllByText(text).length).toBeGreaterThan(0)
  }
  expect(screen.getAllByText('10:20:30 UTC')).toHaveLength(6)
})

test('overview uses live sensors, battery, drive, connected adapter and grouped process readings', () => {
  render(<Dashboard />)
  const data = structuredClone(snapshot)
  const adapters = data.network.value!.interfaces
  adapters.wlan5 = { ...adapters.test0!, connected: true, wireless: true, speed_bits_per_second: 240000000 }
  const row = { application: 'Editor', name: 'worker', executable: 'edit', owned: true, start: 5,
    cpu_percent: 3, rss_bytes: 2 ** 20 }
  sockets[0]!.sendSample({
    ...data,
    batteries: { ...ok, value: [{ name: 'BAT7', charge_percent: 59, health_percent: 93.2 }] },
    sensors: { ...ok, value: [{ name: 'coretemp · Package id 0', unit: '°C', value: 53 }] },
    drives: { ...ok, value: { devices: { sda: { model: null, status: 'ok', read_bps: 2048, write_bps: 0 } } } },
    processes: { ...ok, value: { rows: [{ ...row, pid: 7 }, { ...row, pid: 8 }] } },
  })
  expect(within(screen.getByTitle('Inspect all network interfaces')).getByText('240 Mb/s')).toBeTruthy()
  for (const text of ['53 °C', 'BAT7', '59%', 'Wi-Fi', 'Editor', '6.0%', '2 MiB'])
    expect(screen.getByText(text)).toBeTruthy()
  expect(screen.getByText(/Health 93.2%/).querySelector('.health-icon')).toBeTruthy()
  expect(screen.getByTitle('sda').textContent).toContain('Read 2 KiB/s')
  sockets[0]!.sendSample(next(1))
  expect(screen.queryByText('Editor')).toBeNull()
  expect(screen.queryByText('53 °C')).toBeNull()
})

test('isolates failed sources and explains missing rates', () => {
  const partial = structuredClone(snapshot)
  partial.memory.swap = { measured_at, value: null, error: 'access_denied' }
  partial.disk = { measured_at, value: null, error: 'unavailable' }
  Object.assign(partial.cpu.value!, { status: 'counter_reset', usage_percent: null })
  render(<Dashboard />)
  sockets[0]!.sendSample(partial)
  expect(screen.getByText('Access denied')).toBeTruthy()
  expect(screen.getAllByText('Unavailable').length).toBeGreaterThan(0)
  expect(screen.getByText('Counter reset')).toBeTruthy()
  expect(screen.getAllByText('test0').length).toBeGreaterThan(0)
})

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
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
  expect(screen.getAllByText('test0').length).toBeGreaterThan(0)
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
  expect(history[0]?.cpu).toEqual(next(20).cpu)
  expect(history[0]).not.toHaveProperty('processes')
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

test('changes colors, order and cadence without disconnecting or adding gaps', () => {
  render(<Dashboard />)
  sockets[0]!.sendSample(snapshot)
  fireEvent.click(screen.getByText('Light theme'))
  fireEvent.click(screen.getByText('Settings'))
  fireEvent.click(screen.getByLabelText('Move CPU down'))
  fireEvent.change(screen.getByLabelText('CPU color'), { target: { value: 'Rose' } })
  fireEvent.change(screen.getByLabelText('Refresh interval'), { target: { value: '5' } })
  fireEvent.click(screen.getByText('Overview'))
  expect(screen.getAllByRole('heading')[1]?.textContent).toBe('RAM')
  for (let i = 1; i <= 4; i++) sockets[0]!.sendSample(next(i))
  expect(screen.getByRole('img', { name: /CPU usage/ }).getAttribute('aria-label')).not.toContain(
    '0.0,',
  )
  sockets[0]!.sendSample(next(5))
  expect(screen.getByRole('img', { name: /CPU usage.*0.0, 0.0/ })).toBeTruthy()
  fireEvent.click(screen.getByTitle('Inspect CPU history'))
  const chart = screen.getByRole('slider', { name: 'CPU history' })
  fireEvent.focus(chart)
  expect(chart.getAttribute('aria-valuetext')).toContain('10:20:35.000 UTC · 0.0%')
  fireEvent.keyDown(chart, { key: 'ArrowLeft' })
  expect(chart.getAttribute('aria-valuetext')).toContain('10:20:30.000')
  sockets[0]!.sendSample(next(8))
  expect(screen.getByRole('img', { name: /CPU usage.*gap/ })).toBeTruthy()
  expect(sockets).toHaveLength(1)
})

test('groups apps, sorts individual processes, cancels and separately confirms force', async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true
    },
    close(this: HTMLDialogElement) {
      this.open = false
    },
  })
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'pending' }) })
  vi.stubGlobal('fetch', fetch)
  const row = {
    application: null,
    executable: null,
    pid: 42,
    name: 'Example',
    cpu_percent: 2,
    rss_bytes: 1024,
    start: 100,
    owned: true,
  }
  const processes = { ...ok, value: { rows: [row, { ...row, owned: false, pid: 3 }] } }
  render(<Dashboard />)
  sockets[0]!.sendSample({ ...snapshot, processes })
  fireEvent.click(screen.getByText('Processes'))
  expect(screen.queryByRole('button', { name: 'Browser Tabs' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'System' }))
  expect(screen.queryByText('End task')).toBeNull()
  fireEvent.click(screen.getByText('User'))
  expect(screen.queryByText('Protected')).toBeNull()
  fireEvent.click(screen.getByText('Firefox Tabs'))
  expect(screen.queryByRole('table')).toBeNull()
  expect(document.getElementById('linux-insight-tabs')).toBeTruthy()
  fireEvent.click(screen.getByText('All'))
  expect(screen.getByText('4.0%')).toBeTruthy()
  expect(screen.getByText('2 KiB')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'PID' }))
  expect(screen.getAllByRole('row')[1]?.textContent).toContain('Protected')
  fireEvent.click(screen.getByText('End task'))
  expect(screen.getByText(/Example .*42/)).toBeTruthy()
  fireEvent.click(screen.getByText('Cancel'))
  expect(fetch).not.toHaveBeenCalled()
  for (const action of ['End task', 'Force stop']) {
    fireEvent.click(screen.getByText(action))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.queryByLabelText(/Control code/)).toBeNull()
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: action }))
    })
  }
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
    pid: 42,
    start: 100,
    name: 'Example',
    action: 'end',
    confirmed: true,
  })
  expect(JSON.parse(fetch.mock.calls[1]![1].body).action).toBe('force')
  sockets[0]!.sendSample({ ...next(1), processes: { ...ok, value: { rows: [] } } })
  expect(screen.queryByText('End task')).toBeNull()
  vi.restoreAllMocks()
})

test('separates integrated memory from dedicated VRAM, health and charge', () => {
  const gpu = {
    ...ok,
    value: {
      devices: {
        card9: {
          engine_percent: { render: 0, video: 2.1 },
          model: 'Intel',
          integrated: true,
          source: 'DRM',
          usage_percent: 0,
          resident_bytes: 1024,
          shared_bytes: 2048,
          reserved_used_bytes: 0,
          reserved_total_bytes: null,
          vram_used_bytes: null,
          vram_total_bytes: null,
        },
      },
    },
  }
  render(<Dashboard />)
  sockets[0]!.sendSample({
    ...snapshot,
    vulkan_heap_bytes: { ...ok, value: 3 * 1024 ** 3 },
    gpu,
    batteries: { ...ok, value: [{ name: 'BAT9', charge_percent: 70, health_percent: 90 }] },
  })
  fireEvent.click(screen.getByText('GPU & Graphics'))
  expect(screen.getByText('Render / 3D')).toBeTruthy()
  expect(screen.getByText('2.1%')).toBeTruthy()
  expect(screen.getByText(/3 GiB · shared/)).toBeTruthy()
  expect(screen.getByText(/Integrated · Uses system RAM/)).toBeTruthy()
  expect(screen.getByText('0 B allocated / Unavailable total')).toBeTruthy()
  sockets[0]!.sendSample({ ...next(1), gpu })
  const later = next(2)
  sockets[0]!.sendSample({
    ...later,
    batteries: { ...ok, value: [{ name: 'BAT9', charge_percent: 70, health_percent: 90 }] },
    gpu: {
      ...gpu,
      measured_at: later.cpu.measured_at,
      value: { devices: { card9: { ...gpu.value.devices.card9, usage_percent: 30 } } },
    },
  })
  // Repeated snapshots of a single GPU sample must not skew the average.
  expect(screen.getByText('15.0%')).toBeTruthy()
  fireEvent.click(screen.getByText('Power & Thermals'))
  expect(screen.queryByText(/GPU · card9/)).toBeNull()
  expect(screen.queryByRole('slider', { name: /GPU/ })).toBeNull()
  const clock = screen.getByTitle('Local sensor sample time')
  expect(clock.getAttribute('datetime')).toBe(measured_at)
  expect(clock.textContent).toBe(new Date(measured_at).toLocaleTimeString('en-GB'))
  expect(screen.getByText('Battery').querySelector('.battery-level')).toBeTruthy()
  expect(screen.getByText('70%')).toBeTruthy()
  expect(screen.getByText('Health').querySelector('.health-icon')).toBeTruthy()
  expect(screen.getByText('Health').nextElementSibling?.textContent).toBe('90.0%')
})

test('groups hwmon temperatures and updates visible groups independently of fans', () => {
  render(<Dashboard />)
  const temperature = (name: string, value: number | null = 42) => ({ name, unit: '°C' as const, value })
  sockets[0]!.sendSample({
    ...snapshot,
    sensors: {
      ...ok,
      value: [
        temperature('unknown · temp1'),
        temperature('iwlwifi_1 · temp1', null),
        temperature('acpitz · temp1'),
        temperature('mt7921_phy0 · temp1'),
        temperature('board · VRM'),
        temperature('nvme · Composite'),
        temperature('amdgpu · edge'),
        temperature('coretemp · Core 10'),
        temperature('coretemp · Core 2'),
        temperature('coretemp · Package id 0', 40),
        { name: 'board · fan1', unit: 'RPM', value: 0 },
      ],
    },
  })
  fireEvent.click(screen.getByText('Power & Thermals'))
  expect(screen.getByText('40 °C')).toBeTruthy()
  expect(screen.getByText('Core 2').compareDocumentPosition(screen.getByText('Core 10'))).toBe(4)
  const system = within(screen.getByRole('heading', { name: 'System' }).parentElement!)
  for (const name of ['iwlwifi_1', 'acpitz', 'mt7921_phy0', 'VRM'])
    expect(system.getByText(name)).toBeTruthy()
  expect(system.getByText('Unavailable')).toBeTruthy()
  expect(system.getByTitle('acpitz · temp1').querySelector('i')?.style.width).toBe('42%')
  expect(screen.getByTitle('nvme · Composite').querySelector('i')?.style.width).toBe('42%')
  expect(screen.getByText('0 RPM')).toBeTruthy()
  expect(screen.getByText('unknown').closest('section')?.querySelector('h3')?.textContent).toBe('Other')
  fireEvent.click(screen.getByRole('button', { name: '°F' }))
  expect(screen.getByText('104 °F')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /NVMe SSD/ }))
  expect(screen.getByRole('heading', { name: /NVMe SSD nvme/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '°C' }))

  sockets[0]!.sendSample({ ...next(1), sensors: { ...ok, value: [temperature('k10temp · Tctl', 0)] } })
  expect(screen.getByText('0 °C')).toBeTruthy()
  expect(screen.queryByText('NVMe SSD')).toBeNull()
})

test('searches each child, executable and window without offering to kill a tab host', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ pid: 42, start: 100 }] })
  vi.stubGlobal('fetch', fetch)
  const row = {
    pid: 42,
    name: 'Renderer',
    application: 'Example Studio',
    executable: 'long-executable-name',
    owned: true,
    start: 100,
    cpu_percent: 0,
    rss_bytes: 1024,
  }
  const processes = { ...ok, value: { rows: [row, { ...row, pid: 43, name: 'Helper' }] } }
  render(<Dashboard />)
  sockets[0]!.sendSample({ ...snapshot, processes })
  fireEvent.click(screen.getByText('Processes'))
  const input = screen.getByLabelText('Filter processes')
  const find = (value: string) => fireEvent.change(input, { target: { value } })
  for (const label of ['  STUDIO ', 'long-executable']) {
    find(label)
    expect(screen.getAllByRole('row')).toHaveLength(3)
  }
  find('helper')
  expect(screen.getAllByRole('row')).toHaveLength(2)
  expect(screen.getByText('43')).toBeTruthy()
  find('YouTube')
  await act(async () => vi.advanceTimersByTimeAsync(250))
  expect(screen.getByText('Window · YouTube')).toBeTruthy()
  expect(screen.queryByText('End task')).toBeNull()
  sockets[0]!.sendSample({
    ...next(1),
    processes: { ...ok, value: { rows: [{ ...row, start: 101 }] } },
  })
  expect(screen.queryByText('Window · YouTube')).toBeNull()
  find('42')
  expect(screen.getByText('End task')).toBeTruthy()
  find('')
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('deep link finds a background media session even without a window match', async () => {
  window.history.replaceState(null, '', '/#processes?search=YouTube')
  try {
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => [{ pid: 42, start: 100, source: 'media' }] })
    vi.stubGlobal('fetch', fetch)
    const row = {
      pid: 42,
      start: 100,
      owned: true,
      name: 'browser-bin',
      application: 'Browser',
      executable: null,
      cpu_percent: 1,
      rss_bytes: 1024,
    }
    render(<Dashboard />)
    sockets[0]!.sendSample({ ...snapshot, processes: { ...ok, value: { rows: [row] } } })
    await act(async () => vi.advanceTimersByTimeAsync(250))
    expect(screen.getByText('Media · YouTube')).toBeTruthy()
    expect(screen.getByText('Hosted by Browser')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('How to close a Firefox tab')).toBeTruthy()
    expect(document.getElementById('linux-insight-tabs')?.dataset.search).toBe('youtube')
    expect(screen.queryByText('End task')).toBeNull()
    expect(screen.queryByText('Top apps by CPU')).toBeNull()
    fireEvent.change(screen.getByLabelText('Filter processes'), { target: { value: '' } })
    expect(screen.getByText('End task')).toBeTruthy()
  } finally {
    window.history.replaceState(null, '', '/')
  }
})

test('shares only live user-owned Firefox content metrics with the tab panel', () => {
  const row = {
    pid: 123,
    start: 42,
    name: 'Isolated Web Co',
    owned: true,
    cpu_percent: 0,
    rss_bytes: 1024,
    executable: 'firefox-bin',
    application: 'Firefox',
  }
  const rows = [
    row,
    { ...row, owned: false, pid: 124 },
    { ...row, name: 'firefox-bin', pid: 125 },
    { ...row, executable: 'other', pid: 126 },
  ]
  render(<Dashboard />)
  sockets[0]!.sendSample({ ...snapshot, processes: { ...ok, value: { rows } } })
  fireEvent.click(screen.getByText('Processes'))
  const panel = document.getElementById('linux-insight-tabs')!
  expect(document.querySelector('tbody [data-brand="firefoxbrowser"]')).toBeTruthy()
  expect(document.querySelector('.leaders [data-brand="firefoxbrowser"]')).toBeTruthy()
  expect(JSON.parse(panel.dataset.firefox!)).toEqual([
    { pid: 123, start: 42, cpu: 0, ram: 1024, cpuLabel: '0.0%', ramLabel: '1 KiB' },
  ])
  act(() => sockets[0]!.onclose?.())
  expect(panel.dataset.firefox).toBeUndefined()
})

test('overview keeps history collapsed and puts the read-only tab summary below traffic', () => {
  render(<Dashboard />)
  sockets[0]!.sendSample(snapshot)
  const summary = document.getElementById('linux-insight-tabs')!
  expect(summary.dataset.compact).toBe('true')
  expect(
    screen.getByText('Network traffic').compareDocumentPosition(summary) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(screen.getByTitle('Inspect RAM history').parentElement?.hasAttribute('open')).toBe(false)
  fireEvent.click(screen.getByText('CPU & RAM'))
  expect(screen.getByRole('slider', { name: 'CPU history' })).toBeTruthy()
  expect(
    within(screen.getByRole('slider', { name: 'CPU history' })).getByText('Scale 0–25%'),
  ).toBeTruthy()
  fireEvent.click(screen.getByText('Processes'))
  expect(document.getElementById('linux-insight-tabs')!.dataset.compact).toBeUndefined()
})

test('shows local boot time from the sample consistently across views', () => {
  const boot = '2025-12-30T06:00:30Z'
  const processor = {
    ...ok,
    value: {
      model: 'Example',
      cores: [],
      uptime_seconds: 188400,
      booted_at: boot,
      uptime_source: 'timesync' as const,
    },
  }
  render(<Dashboard />)
  sockets[0]!.sendSample({ ...snapshot, processor })
  const checkBoot = () => {
    const times = screen.getAllByText(/^Started /)
    expect(times).toHaveLength(2)
    for (const time of times) {
      expect(time.getAttribute('datetime')).toBe(boot)
      expect(time.textContent).toContain(new Date(boot).toLocaleTimeString('en-GB'))
      expect(time.title).toContain('First clock sync')
    }
  }
  checkBoot()
  fireEvent.click(screen.getByText('CPU & RAM'))
  expect(screen.getByText('2d 4 h 20 min')).toBeTruthy()
  checkBoot()
})

test('distinguishes physical cores from logical CPUs and tolerates missing topology', () => {
  const cores = ['cpu0', 'cpu1', 'cpu4'].map((name) => ({
    name, usage_percent: 5, frequency_mhz: null, policy_cpus: null,
  }))
  const processor = {
    ...ok,
    value: { model: 'Example', cores, physical_cores: 2, uptime_seconds: 30 },
  }
  render(<Dashboard />)
  sockets[0]!.sendSample({ ...snapshot, processor })
  expect(screen.getByText('2 physical cores · 3 logical CPUs')).toBeTruthy()
  fireEvent.click(screen.getByText('CPU & RAM'))
  const stat = (name: string) => screen.getByRole('heading', { name }).nextElementSibling?.textContent
  expect(stat('Physical cores')).toBe('2')
  expect(stat('Logical CPUs')).toBe('3')
  sockets[0]!.sendSample({
    ...next(1),
    processor: { ...ok, value: { ...processor.value, physical_cores: null } },
  })
  expect(stat('Physical cores')).toBe('Unavailable')
  expect(stat('Logical CPUs')).toBe('3')
})

test('aligns the live charts while preserving the original disk timestamp', () => {
  render(<Dashboard />)
  sockets[0]!.sendSample(next(4))
  sockets[0]!.sendSample(next(5))
  for (const resource of ['CPU', 'RAM', 'Swap', 'Root disk /']) {
    fireEvent.click(screen.getByTitle('Inspect ' + resource + ' history'))
    const chart = screen.getByRole('slider', { name: resource + ' history' })
    fireEvent.focus(chart)
    fireEvent.keyDown(chart, { key: 'Home' })
    expect(chart.getAttribute('aria-valuetext')).toContain('10:20:34.000 UTC')
    if (resource === 'Root disk /') {
      expect(chart.parentElement?.querySelector('time')?.dateTime).toBe(measured_at)
    }
  }
})

test('keeps elapsed time across recording gaps and falls back on clock reversal', () => {
  const times = [0, 1, 10].map((second) => next(second).cpu.measured_at)
  expect(timePositions([times[0]!, times[1]!, '', times[2]!])).toEqual([0, 10, 55, 100])
  expect(timePositions(times.reverse())).toEqual([0, 50, 100])
})

test('shows the live alert badge and supports quick jump and collapse', () => {
  render(<Dashboard />)
  sockets[0]!.sendSample(snapshot)
  const nav = within(screen.getByRole('navigation'))
  expect(nav.getByLabelText('CPU & RAM').textContent).toBe('CPU & RAM')
  expect(nav.getByTitle('2 recent session alerts').textContent).toBe('2')
  fireEvent.click(screen.getByLabelText('Collapse sidebar'))
  screen.getByLabelText('Expand sidebar')
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  screen.getByLabelText('Collapse sidebar')
  const search = screen.getByLabelText('Quick jump')
  fireEvent.change(search, { target: { value: 'nothing' } })
  screen.getByText('No matching pages')
  fireEvent.keyDown(search, { key: 'Escape' })
  fireEvent.change(search, { target: { value: 'gpu' } })
  expect(nav.getAllByRole('button')).toHaveLength(1)
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(nav.getByLabelText('GPU & Graphics').getAttribute('aria-current')).toBe('page')
  expect(nav.getAllByRole('button')).toHaveLength(9)
  act(() => sockets[0]!.onclose?.())
  expect(nav.queryByTitle('2 recent session alerts')).toBeNull()
})

test('keeps the Overview sidebar independent of the compact Firefox summary', () => {
  const { container } = render(<Dashboard />)
  sockets[0]!.sendSample(snapshot)
  const summary = document.getElementById('linux-insight-tabs')!
  const panel = document.createElement('div')
  panel.className = 'compact'
  summary.append(panel)
  const sidebar = container.querySelector('.topbar')!
  const collapsed = () => sidebar.matches('.shell > .topbar.sidebar-collapsed')
  fireEvent.click(screen.getByLabelText('Collapse sidebar'))
  expect(collapsed()).toBe(true)
  fireEvent.click(screen.getByLabelText('Expand sidebar'))
  expect(collapsed()).toBe(false)
  expect(summary.contains(panel)).toBe(true)
  expect(sidebar.querySelector('.brand > svg')).toBeTruthy()
  expect(sidebar.querySelector('.brand p svg, .time-ring')).toBeNull()
})

test('keeps the question and a single pending diagnosis across CPU & RAM visits', async () => {
  let finish!: (response: Response) => void
  const answer = new Promise<Response>(resolve => { finish = resolve })
  const chat = vi.fn<(signal: AbortSignal) => Promise<Response>>().mockReturnValue(answer)
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url.endsWith('/chat')
      ? chat(init.signal!)
      : Promise.resolve(Response.json({
          enabled: true, model: 'test:3b', models: ['test:3b'], status: 'ready',
        })),
  )
  render(<Dashboard />)
  sockets[0]!.sendSample(snapshot)
  const open = async (page: string) => {
    fireEvent.click(screen.getByLabelText(page))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  }
  const input = () => screen.getByLabelText('Question in Romanian or English') as HTMLTextAreaElement
  const question = 'Why is RAM usage high?'
  await open('Diagnostics')
  expect(screen.getByRole('navigation', { name: 'Dashboard' }).closest('[popover]')).toBeNull()
  expect(screen.queryByText('Changes saved')).toBeNull()
  fireEvent.change(input(), { target: { value: question } })
  await open('CPU & RAM')
  await open('Diagnostics')
  expect(input().value).toBe(question)
  fireEvent.click(screen.getByRole('button', { name: 'Ask Ollama' }))
  await open('CPU & RAM')
  expect(chat.mock.calls[0]![0].aborted).toBe(false)
  await open('Diagnostics')
  screen.getByText(/Waiting for Ollama/)
  await open('CPU & RAM')
  await act(async () => {
    finish(Response.json({
      status: 'ok', events: [],
      answer: 'Memory pressure',
    }))
  })
  await open('Diagnostics')
  expect(input().value).toBe(question)
  screen.getByText('Memory pressure')
  expect(chat).toHaveBeenCalledTimes(1)
})

test('groups sibling threads and pauses only the selected hardware view', () => {
  const cores = ['P', 'P', 'E'].map((kind, i) => ({
    name: 'cpu' + i,
    siblings: i < 2 ? '0,1' : '2',
    kind,
    usage_percent: i * 10,
    frequency_mhz: 900,
    policy_cpus: null,
  }))
  const processor = { ...ok, value: { model: 'Hybrid', cores, uptime_seconds: 90 } }
  render(<Dashboard />)
  sockets[0]!.sendSample({ ...snapshot, processor })
  fireEvent.click(screen.getByText('CPU & RAM'))
  expect(screen.getByText('P0').parentElement?.textContent).toContain('5.0%')
  expect(screen.getByText('E0').parentElement?.textContent).toContain('20.0%')
  fireEvent.click(screen.getByLabelText('Pause display'))
  fireEvent.change(screen.getByLabelText('Chart range'), { target: { value: '30' } })
  expect(screen.queryByText('60s')).toBeNull()
  sockets[0]!.sendSample(next(40))
  expect(screen.getByText('P0')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Resume display'))
  expect(screen.queryByText('P0')).toBeNull()
  expect(screen.getByLabelText('CPU history').getAttribute('aria-valuemax')).toBe('0')
  expect(sockets).toHaveLength(1)
})

test('storage distinguishes root space, physical capacity, adapter state and paused readings', () => {
  const sample = structuredClone(snapshot)
  sample.drives = { ...ok, value: { devices: {
    nvme2n1: { model: 'Sample SSD', capacity_bytes: 1e12, read_bps: 0, write_bps: 1024, status: 'ok' },
    disk2: { model: 'Other drive', read_bps: null, write_bps: null, status: 'warming_up' },
  } } }
  const adapters = sample.network.value!.interfaces
  adapters.test0!.connected = false
  adapters.wifi1 = { ...adapters.test0!, wireless: true, connected: true,
    speed_bits_per_second: 117e6, model: 'sample-driver · 1234:ABCD' }
  render(<Dashboard />)
  sockets[0]!.sendSample(sample)
  fireEvent.click(screen.getByLabelText('Storage & Disks'))
  screen.getByText('Storage & Network')
  screen.getByText('1 TB')
  screen.getByText('256 B free')
  screen.getByText('50.0%')
  screen.getByText('Connected')
  screen.getByText('1234:ABCD')
  screen.getByText('117')
  expect(screen.queryByLabelText('Chart range')).toBeNull()
  fireEvent.click(screen.getByLabelText('Pause display'))
  adapters.wifi1.speed_bits_per_second = 150e6
  sample.cpu.measured_at = '2026-01-01T10:20:31Z'
  sockets[0]!.sendSample(sample)
  screen.getByText('117')
  fireEvent.click(screen.getByLabelText('Resume display'))
  screen.getByText('150')
  fireEvent.change(screen.getByLabelText('Network adapter'), { target: { value: 'test0' } })
  screen.getByText('Disconnected')
  fireEvent.change(screen.getByLabelText('Drive'), { target: { value: 'disk2' } })
  screen.getByRole('heading', { name: 'Other drive' })
  expect(screen.getAllByText('Warming up')).toHaveLength(2)
  sockets[0]!.sendSample(snapshot)
  screen.getByText('State unknown')
  expect(screen.queryByLabelText('Drive')).toBeNull()
})
