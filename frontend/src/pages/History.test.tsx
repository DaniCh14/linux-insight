import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { History } from '../components/History'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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

test('displays alerts, keyboard-accessible gaps and older records', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json({ ...page, available: false, rows: [], older: null }))
  vi.stubGlobal('fetch', request)
  render(<History />)
  await screen.findByText('RAM · 81.0%')
  screen.getByText('Gap in recording')
  const chart = screen.getByRole('slider', { name: 'CPU average history' })
  fireEvent.focus(chart)
  fireEvent.keyDown(chart, { key: 'ArrowLeft' })
  expect(chart.getAttribute('aria-valuetext')).toContain('Gap')
  fireEvent.click(screen.getByText('Older'))
  await screen.findByText(/History storage unavailable/)
  expect(request.mock.calls[1]![0]).toMatch(/history\/10000$/)
  screen.getByText('RAM · 81.0%')
})

test('reports invalid history without rendering records', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({})))
  render(<History />)
  await screen.findByText(/History disconnected/)
  expect(screen.queryAllByRole('slider')).toHaveLength(0)
})

test('jumps to a UTC boundary without walking every page', async () => {
  const request = vi.fn().mockImplementation(() => Promise.resolve(Response.json(page)))
  vi.stubGlobal('fetch', request)
  render(<History />)
  fireEvent.change(await screen.findByLabelText('Before (UTC)'), {
    target: { value: '2025-01-01T00:00' },
  })
  fireEvent.click(screen.getByText('Go'))
  await screen.findByText('RAM · 81.0%')
  expect(request.mock.calls[1]![0]).toMatch(/history\/1735689600000$/)
})
