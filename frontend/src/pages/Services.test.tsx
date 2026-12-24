import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Services } from '../components/Services'

const unit = {
  name: 'cups.service',
  description: 'Printing',
  startup: 'enabled',
  state: 'active',
  sub: 'running',
  control: true,
}
const result = {
  status: 'ok',
  limited: false,
  truncated: false,
  units: [unit, { ...unit, name: 'dbus.service', description: 'Bus', control: false }],
  entries: [],
}
function setup() {
  const request = vi.fn().mockImplementation(async () => Response.json(result))
  vi.stubGlobal('fetch', request)
  return request
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('requires confirmation, reports denial and refreshes the state', async () => {
  const request = setup()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  render(<Services online />)
  fireEvent.click(await screen.findByText('dbus.service'))
  expect(screen.queryByText('Restart')).toBeNull()
  fireEvent.click(screen.getByText('cups.service'))
  fireEvent.click(screen.getByText('Stop'))
  expect(request).toHaveBeenCalledTimes(1)
  expect(confirm.mock.calls[0]?.[0]).toContain('STOP cups.service')
  request.mockResolvedValueOnce(Response.json({ ...result, status: 'denied' }))
  fireEvent.click(screen.getByText('Restart'))
  await screen.findByText(/Access denied/)
  expect(request.mock.calls[1]?.[0]).toMatch(/services\/control$/)
  expect(JSON.parse(request.mock.calls[1]?.[1].body)).toEqual({
    name: unit.name,
    action: 'restart',
    confirmed: true,
  })
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3))
})

test('disables stale actions and filters by selected unit', async () => {
  const request = setup()
  render(<Services online={false} />)
  fireEvent.click(await screen.findByText(unit.name))
  expect(screen.getByText('Stop').closest('button')?.disabled).toBe(true)
  fireEvent.click(screen.getByText('View logs'))
  await screen.findByText(/No matching events/)
  expect(JSON.parse(request.mock.calls[1]?.[1].body).service).toBe(unit.name)
  fireEvent.change(screen.getByLabelText('Priority'), { target: { value: '0' } })
  fireEvent.click(screen.getByText('Apply filters'))
  await screen.findByText(/No matching events/)
  expect(JSON.parse(request.mock.calls[2]?.[1].body).priority).toBe(0)
})

test('opens the ten minutes around an alert and searches filtered results', async () => {
  const request = setup().mockResolvedValueOnce(
    Response.json({
      ...result,
      limited: true,
      truncated: true,
      entries: [{ at: 500000, service: unit.name, priority: 3, summary: 'Operation failed' }],
    }),
  )
  render(<Services online alertAt={500000} />)
  await screen.findByText('Operation failed')
  expect(JSON.parse(request.mock.calls[0]?.[1].body)).toEqual({ start: 200000, end: 800000 })
  screen.getByText(/Limited access/)
  screen.getByText(/Result limit/)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'timeout' } })
  screen.getByText(/No matching events/)
})
