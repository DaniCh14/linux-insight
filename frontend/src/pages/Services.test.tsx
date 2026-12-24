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
const detail = {
  pid: 842,
  memory_bytes: 14680064,
  uptime_seconds: 45,
  fragment: '/lib/systemd/system/cups.service',
  preset: 'enabled',
  service_type: 'notify',
  state: 'active',
  startup: 'enabled',
}

function setup() {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true
    },
    close(this: HTMLDialogElement) {
      this.open = false
    },
  })
  const request = vi
    .fn()
    .mockImplementation(async (_url, init) =>
      Response.json(JSON.parse(init.body).name ? { ...result, detail } : result),
    )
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
  fireEvent.click(screen.getByLabelText('Close details'))
  fireEvent.click(screen.getByText('cups.service'))
  await screen.findByText('842')
  fireEvent.click(screen.getByText('Stop'))
  expect(request).toHaveBeenCalledTimes(3)
  expect(confirm.mock.calls[0]?.[0]).toContain('STOP cups.service')
  request.mockResolvedValueOnce(Response.json({ ...result, status: 'denied' }))
  fireEvent.click(screen.getByText('Restart'))
  await screen.findByText(/Access denied/)
  expect(request.mock.calls[3]?.[0]).toMatch(/services\/control$/)
  expect(JSON.parse(request.mock.calls[3]?.[1].body)).toEqual({
    name: unit.name,
    action: 'restart',
    confirmed: true,
  })
  await waitFor(() => expect(request).toHaveBeenCalledTimes(5))
})

test('disables stale actions and filters by selected unit', async () => {
  const request = setup()
  render(<Services online={false} />)
  fireEvent.click(await screen.findByText(unit.name))
  expect(screen.getByText('Stop').closest('button')?.disabled).toBe(true)
  expect(screen.queryByText('Logs')).toBeNull()
  expect(request).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByText(/Warnings & errors/))
  await screen.findByText(/No warnings or errors/)
  const query = JSON.parse(request.mock.calls[2]?.[1].body)
  expect(query.service).toBe(unit.name)
  expect(query.end - query.start).toBe(3600000)
  fireEvent.click(screen.getByLabelText('Close details'))
  fireEvent.click(screen.getByText('dbus.service'))
  expect(screen.queryByText(/No warnings or errors/)).toBeNull()
  await screen.findByText('842')
  screen.getByText('Read only')
})

test('opens, refreshes and closes the selected service snapshot', async () => {
  const request = setup()
  render(<Services online />)
  fireEvent.click(await screen.findByText('cups.service'))
  await screen.findByText('14 MiB')
  screen.getByText('45 s')
  screen.getByText(detail.fragment)
  screen.getByText('notify')
  expect(JSON.parse(request.mock.calls[1]?.[1].body)).toEqual({ name: unit.name })
  request.mockResolvedValueOnce(
    Response.json({
      ...result,
      detail: { ...detail, pid: null, memory_bytes: 0, uptime_seconds: null, state: 'inactive' },
    }),
  )
  fireEvent.click(screen.getByLabelText('Refresh details'))
  await screen.findByText('0 B')
  expect(screen.queryByText('842')).toBeNull()
  expect(screen.getByText('Stop').closest('button')?.disabled).toBe(true)
  fireEvent.click(screen.getByLabelText('Close details'))
  expect(screen.queryByRole('dialog')).toBeNull()
})
