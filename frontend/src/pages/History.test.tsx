import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { History } from '../components/History'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const row = { end_ms: 10000, cpu: 8, ram: 80, disk: 10, swap: null, gap: true }
const page = {
  retention_days: 7,
  configured: true,
  available: true,
  rows: [row, { ...row, end_ms: 40000 }],
  older: 10000,
  rules: { ram: { threshold: 75, duration: 30, cooldown: 60 } },
  alerts: [{ metric: 'ram', value: 81, measured_at: '2026-01-01T10:00:00Z' }],
}

test('displays alerts, keyboard-accessible gaps and storage failures', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json({ ...page, available: false, rows: [], older: null }))
  vi.stubGlobal('fetch', request)
  render(<History />)
  await screen.findByText('Alert rules (1)')
  const toggle = screen.getByRole('button', { name: 'Alert rules (1)' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByText('RAM · 81.0%')).toBeNull()
  expect(screen.queryByText('High RAM usage')).toBeNull()
  fireEvent.click(toggle)
  screen.getByText('RAM · 81.0%')
  screen.getByText('High RAM usage')
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(toggle)
  expect(screen.queryByText('RAM · 81.0%')).toBeNull()
  screen.getByText('Gap in recording')
  const chart = screen.getByRole('slider', { name: 'CPU average history' })
  fireEvent.focus(chart)
  fireEvent.keyDown(chart, { key: 'ArrowLeft' })
  expect(chart.getAttribute('aria-valuetext')).toContain('Gap')
  fireEvent.click(screen.getByText('Last 24 hours'))
  await screen.findByText(/History storage unavailable/)
  expect(request.mock.calls[1]![0]).toContain('/history/range/')
  screen.getByText('1 recent alert')
})

test('reports invalid history without rendering records', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({})))
  render(<History />)
  await screen.findByText(/History disconnected/)
  expect(screen.queryAllByRole('slider')).toHaveLength(0)
})

test('uses local time and rejects reversed ranges', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 24, 15).getTime())
  const request = vi.fn().mockImplementation(() => Promise.resolve(Response.json(page)))
  vi.stubGlobal('fetch', request)
  render(<History />)
  await screen.findByText('Alert rules (1)')
  fireEvent.click(screen.getByText('Custom range'))
  fireEvent.change(screen.getByLabelText('From hour'), { target: { value: '10' } })
  fireEvent.change(screen.getByLabelText('To hour'), { target: { value: '09' } })
  fireEvent.click(screen.getByText('Apply range'))
  screen.getByText(/end time after/)
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.change(screen.getByLabelText('To hour'), { target: { value: '11' } })
  fireEvent.click(screen.getByText('Apply range'))
  await screen.findByText('Alert rules (1)')
  const start = new Date(2026, 11, 24, 10).getTime()
  expect(request.mock.calls[1]![0]).toContain('/range/' + start + '/' + (start + 3600000))
})

test('preserves midnight, noon and minutes across 24 h and AM/PM switches', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 25, 16).getTime())
  const request = vi.fn().mockImplementation(() => Promise.resolve(Response.json(page)))
  vi.stubGlobal('fetch', request)
  render(<History />)
  await screen.findByText('Alert rules (1)')
  fireEvent.click(screen.getByText('Custom range'))
  const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement
  const change = (name: string, value: string) => fireEvent.change(select(name), { target: { value } })
  expect(select('From hour').options).toHaveLength(24)
  change('From hour', '00')
  change('From minute', '05')
  change('To hour', '12')
  fireEvent.click(screen.getByText('12 h (AM/PM)'))
  for (const label of ['From', 'To'])
    expect(select(label + ' hour').selectedOptions[0]!.text).toBe('12')
  expect(select('From AM/PM').selectedOptions[0]!.text).toBe('AM')
  expect(select('To AM/PM').selectedOptions[0]!.text).toBe('PM')
  change('To AM/PM', '0')
  change('To hour', '01')
  change('To AM/PM', '12')
  fireEvent.click(screen.getByText('24 h'))
  expect(select('From hour').value).toBe('00')
  expect(select('From minute').value).toBe('05')
  expect(select('To hour').value).toBe('13')
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('12 h (AM/PM)'))
  fireEvent.click(screen.getByText('Apply range'))
  await screen.findByText('Alert rules (1)')
  const start = new Date(2026, 11, 25, 0, 5).getTime()
  const end = new Date(2026, 11, 25, 13).getTime()
  expect(request.mock.calls[1]![0]).toContain('/range/' + start + '/' + end)
})

test('loads the entire selected rolling interval', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 24, 15).getTime())
  const request = vi.fn().mockImplementation(() => Promise.resolve(Response.json(page)))
  vi.stubGlobal('fetch', request)
  render(<History />)
  for (const [label, hours] of [['Last hour', 1], ['Last 24 hours', 24], ['Last 7 days', 168]] as const) {
    fireEvent.click(screen.getByText(label))
    await screen.findByText('Alert rules (1)')
    const [start, end] = request.mock.calls.at(-1)![0].split('/').slice(-2).map(Number)
    expect(end - start).toEqual(hours * 3600000)
  }
})

test('clamps a week to local monitoring start and blocks earlier dates', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 24, 15).getTime())
  const request = vi.fn().mockImplementation(() => Promise.resolve(Response.json(page)))
  vi.stubGlobal('fetch', request)
  render(<History />)
  fireEvent.click(screen.getByText('Last 7 days'))
  await screen.findByText('Alert rules (1)')
  fireEvent.click(screen.getByText('Custom range'))
  const from = screen.getByLabelText('From date') as HTMLInputElement
  expect(from.min).toBe('2026-12-24')
  expect(from.value).toBe(from.min)
  expect(from.validity.valid).toBe(true)
  fireEvent.change(from, { target: { value: '2026-12-23' } })
  expect(from.validity.rangeUnderflow).toBe(true)
  fireEvent.click(screen.getByText('Apply range'))
  expect(request).toHaveBeenCalledTimes(2)
})

test('keeps the session summary compact and separates fills across gaps', async () => {
  const rules = { cpu: page.rules.ram, ram: page.rules.ram, disk: page.rules.ram }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...page, alerts: [], rules })))
  render(<History />)
  await screen.findByText('No alerts this session')
  expect(screen.queryByText('High CPU usage')).toBeNull()
  const charts = screen.getAllByRole('slider')
  expect(charts).toHaveLength(4)
  expect(charts[0]!.querySelectorAll('path[fill^="url"]')).toHaveLength(2)
  expect(charts[2]!.querySelectorAll('path')).toHaveLength(0)
  fireEvent.click(screen.getByText('Alert rules (3)'))
  expect(screen.getAllByText('Active')).toHaveLength(3)
})

test('shows nearby warnings inside the alert without leaving history', async () => {
  const at = Date.parse(page.alerts[0]!.measured_at)
  const request = vi.fn().mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(
    Response.json({
      status: 'ok', units: [], limited: true, truncated: true,
      entries: [
        { at, service: 'cups.service', priority: 3, summary: 'Operation failed' },
        { at, service: 'cups.service', priority: 6, summary: 'Started' },
      ],
    }),
  )
  vi.stubGlobal('fetch', request)
  render(<History />)
  fireEvent.click(await screen.findByText('Alert rules (1)'))
  fireEvent.click(screen.getByText(/Nearby warnings/))
  await screen.findByText('Operation failed')
  screen.getByText(/Limited access/)
  screen.getByText(/latest 200/)
  expect(screen.queryByText('Started')).toBeNull()
  expect(JSON.parse(request.mock.calls[1]![1].body)).toEqual({ start: at - 300000, end: at + 300000 })
  fireEvent.click(screen.getByText(/Nearby warnings/))
  expect(screen.queryByText('Operation failed')).toBeNull()
  screen.getByText('RAM · 81.0%')
})
