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
  expect(screen.queryByText('Logs')).toBeNull()
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText(/Warnings & errors/))
  await screen.findByText(/No warnings or errors/)
  const query = JSON.parse(request.mock.calls[1]?.[1].body)
  expect(query.service).toBe(unit.name)
  expect(query.end - query.start).toBe(3600000)
  fireEvent.click(screen.getByText('dbus.service'))
  expect(screen.queryByText(/No warnings or errors/)).toBeNull()
  screen.getByText('Read only')
})
