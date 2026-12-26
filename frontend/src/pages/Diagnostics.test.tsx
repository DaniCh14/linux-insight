import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Diagnostics } from '../components/Diagnostics'

import { AISettings } from '../components/AISettings'

const defaults = { enabled: true, model: 'qwen:7b', models: ['qwen:7b'], status: 'ready' }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('asks only on submit, lists executed tools and clears old results', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json(defaults)).mockResolvedValueOnce(Response.json({
    status: 'partial',
    events: [
      { name: 'get_cpu_usage', outcome: 'ok', evidence: '12:00 UTC 42%' },
      { name: 'get_gpu_stats', outcome: 'unavailable', evidence: '' },
    ],
    answer: 'Review history',
  })).mockRejectedValueOnce(new Error())
  vi.stubGlobal('fetch', request)
  const { rerender } = render(<Diagnostics online={false} />)
  await screen.findByText('qwen:7b')
  const input = screen.getByRole('textbox')
  const ask = screen.getByRole('button', { name: 'Ask Ollama' })
  fireEvent.change(input, { target: { value: 'CPU and GPU' } })
  fireEvent.click(ask)
  rerender(<Diagnostics online />)
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.click(ask)
  await screen.findByText('get_cpu_usage')
  screen.getByText('12:00 UTC 42%')
  screen.getByText(/· unavailable/)
  screen.getByText('Review history')
  expect(request.mock.calls[1]![1].body).toBe('{"question":"CPU and GPU","model":"qwen:7b","history":[]}')
  fireEvent.click(ask)
  await screen.findByText(/Could not reach/)
  expect(screen.queryByText('Review history')).toBeNull()
})

test('discovers and tests models, then reuses saved preferences on Diagnostics', async () => {
  let saved = { ...defaults }
  const request = vi.fn(async (_url, init) => {
    const command = JSON.parse(init.body)
    if (command.action === 'refresh') saved.models = [...saved.models, 'qwen:3b']
    if (command.action === 'enable') saved.enabled = command.enabled
    if (command.action === 'select') saved = { ...saved, model: command.model }
    return Response.json({ ...saved, status: !saved.enabled ? 'off' : command.action === 'test' ? 'tested' : 'ready' })
  })
  vi.stubGlobal('fetch', request)
  const { unmount } = render(<AISettings />)
  await screen.findByText('qwen:7b')
  fireEvent.click(screen.getByText('Refresh models'))
  await screen.findByText('qwen:3b')
  fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'qwen:3b' } })
  await screen.findByText('Saved for future questions.')
  fireEvent.click(screen.getByText('Test connection'))
  await screen.findByText(/Connection successful/)
  expect(request.mock.calls.map(call => JSON.parse(call[1].body).action)).toEqual(['read', 'refresh', 'select', 'test'])
  unmount()
  render(<Diagnostics online />)
  await screen.findByText('qwen:3b')
  expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('qwen:3b')
  const ask = screen.getByText('Ask Ollama') as HTMLButtonElement
  const input = screen.getByPlaceholderText('Type a question') as HTMLInputElement
  expect(input.value).toBe('')
  expect(ask.disabled).toBe(true)
  fireEvent.change(input, { target: { value: 'CPU' } })
  expect(ask.disabled).toBe(false)
  fireEvent.click(screen.getByLabelText('Enable AI'))
  await screen.findByText(/AI is off/)
  expect(ask.disabled).toBe(true)
  fireEvent.click(screen.getByLabelText('Enable AI'))
  await waitFor(() => expect(ask.disabled).toBe(false))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '  ' } })
  expect(ask.disabled).toBe(true)
})

test('keeps questions blocked when Ollama is unreachable or the model is missing', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ ...defaults, models: [], status: 'offline' }))
    .mockResolvedValueOnce(Response.json({ ...defaults, models: [], status: 'missing' }))
  vi.stubGlobal('fetch', request)
  render(<Diagnostics online />)
  await screen.findByText(/Cannot reach Ollama/)
  fireEvent.click(screen.getByText('Refresh models'))
  await screen.findByText(/No local models found/)
  expect((screen.getByText('Ask Ollama') as HTMLButtonElement).disabled).toBe(true)
})

test('shows natural replies without tools, bounds context and clears it on new chat', async () => {
  const turns: { question: string; answer: string }[] = []
  const request = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('settings')) return Response.json(defaults)
    const { question, history } = JSON.parse(String(init.body))
    expect(history).toEqual(turns.slice(-2))
    const answer = 'Reply to ' + question
    turns.push({ question, answer })
    return Response.json({ status: 'ok', events: [], answer })
  })
  vi.stubGlobal('fetch', request)
  render(<Diagnostics online />)
  await screen.findByText('qwen:7b')
  for (const text of ['How do rainbows form?', 'Why?', 'Tell me more', 'Summarize']) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
    fireEvent.click(screen.getByText('Ask Ollama'))
    await screen.findByText('Reply to ' + text)
    expect(screen.queryByText('Hypothesis')).toBeNull()
    expect(screen.queryByText('Tool activity & evidence')).toBeNull()
  }
  fireEvent.click(screen.getByText('New chat'))
  expect(screen.queryByText('Reply to Summarize')).toBeNull()
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('')
  turns.length = 0
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hello' } })
  fireEvent.click(screen.getByText('Ask Ollama'))
  await screen.findByText('Reply to Hello')
})

test.each(['gemini-3.1-flash-lite', 'gemini-helium'])('keeps local exchanges out of %s requests and labels cloud use', async cloud => {
  let model = defaults.model
  const chats: object[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (url.endsWith('settings')) {
      model = body.model ?? model
      return Response.json({ ...defaults, model, models: [defaults.model, cloud] })
    }
    chats.push(body)
    return Response.json({ status: 'ok', events: [], answer: 'Reply from ' + model })
  }))
  render(<Diagnostics online />)
  await screen.findByText('qwen:7b')
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'Local question' } })
  fireEvent.click(screen.getByText('Ask Ollama'))
  await screen.findByText('Reply from qwen:7b')
  fireEvent.change(screen.getByLabelText('Model'), { target: { value: cloud } })
  await screen.findByText(/Google receives/)
  fireEvent.change(input, { target: { value: 'Cloud question' } })
  fireEvent.click(screen.getByText('Ask Gemini'))
  await screen.findByText('Reply from ' + cloud)
  expect(chats[1]).toEqual({ question: 'Cloud question', model: cloud, history: [] })
})
