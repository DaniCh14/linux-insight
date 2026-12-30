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
  const input = screen.getByPlaceholderText('Describe an issue or ask a question...') as HTMLTextAreaElement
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
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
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
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('')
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
  screen.getByText('Cloud assistant')
  screen.getByText('Gemini configured')
  fireEvent.change(input, { target: { value: 'Cloud question' } })
  fireEvent.click(screen.getByText('Ask Gemini'))
  await screen.findByText('Reply from ' + cloud)
  expect(chats[1]).toEqual({ question: 'Cloud question', model: cloud, history: [] })
})

test('renders split UTF-8 fragments before completion and retains interrupted text outside history', async () => {
  let stream!: ReadableStreamDefaultController<Uint8Array>
  const request = vi.fn().mockResolvedValueOnce(Response.json(defaults))
  for (let i = 0; i < 2; i++) {
    request.mockImplementationOnce(() => Promise.resolve(new Response(
      new ReadableStream<Uint8Array>({ start(controller) { stream = controller } }),
      { headers: { 'Content-Type': 'application/x-ndjson' } },
    )))
  }
  vi.stubGlobal('fetch', request)
  render(<Diagnostics online />)
  await screen.findByText('qwen:7b')
  const ask = screen.getByText('Ask Ollama') as HTMLButtonElement
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hello' } })
  fireEvent.click(ask)
  const encode = (event: object) => new TextEncoder().encode(JSON.stringify(event) + '\n')
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  const bytes = encode({ delta: 'Bună' })
  stream.enqueue(bytes.slice(0, -4))
  stream.enqueue(bytes.slice(-4))
  await screen.findByText('Bună')
  screen.getByRole('button', { name: 'Stop' })
  stream.close()
  await screen.findByText(/Could not reach diagnostics/)
  screen.getByText('Bună')
  screen.getByText('Incomplete answer')
  fireEvent.click(ask)
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3))
  expect(JSON.parse(request.mock.calls[2]![1].body).history).toEqual([])
  stream.enqueue(encode({ delta: 'Salut' }))
  await screen.findByText('Salut')
  stream.enqueue(encode({ status: 'ok', events: [], answer: 'Salut!' }))
  stream.close()
  await screen.findByText('Salut!')
  expect(ask.disabled).toBe(false)
})

test('saves the selected Gemini reasoning level and hides it on Ollama', async () => {
  const model = 'gemini-helium'
  const request = vi.fn(async (_url, init) => {
    const command = JSON.parse(init.body)
    return Response.json({
      ...defaults, model: command.model ?? model, models: [model, defaults.model],
      levels: command.model === defaults.model ? [] : ['MINIMAL', 'HIGH', 'XHIGH'],
      reasoning: command.level ? { [model]: command.level } : {},
    })
  })
  vi.stubGlobal('fetch', request)
  render(<AISettings />)
  const select = await screen.findByLabelText('Reasoning') as HTMLSelectElement
  expect(select.value).toBe('MINIMAL')
  fireEvent.change(select, { target: { value: 'XHIGH' } })
  await waitFor(() => expect(select.value).toBe('XHIGH'))
  expect(JSON.parse(request.mock.calls[1]![1].body)).toEqual({ action: 'select', model, level: 'XHIGH' })
  fireEvent.change(screen.getByLabelText('Model'), { target: { value: defaults.model } })
  await waitFor(() => expect(screen.queryByLabelText('Reasoning')).toBeNull())
})

test('formats model replies while keeping remote media, links and HTML inert', async () => {
  const answer = [
    '## 1. Limits', 'Use *quotas* carefully.', '- **Requests** per minute',
    '[Example](https://example.org) ![Pixel](https://example.org/pixel)',
    '<img src="https://example.org/other">', '<script>alert(1)</script>',
  ].join('\n\n')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(defaults))
    .mockResolvedValueOnce(Response.json({ status: 'ok', events: [], answer })))
  const { container } = render(<Diagnostics online />)
  await screen.findByText('qwen:7b')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain limits' } })
  fireEvent.click(screen.getByText('Ask Ollama'))
  await screen.findByRole('heading', { name: '1. Limits', level: 3 })
  screen.getByRole('heading', { name: /Result · qwen:7b/ })
  expect(screen.getByText('quotas').tagName).toBe('EM')
  expect(screen.getByText('Requests').closest('li strong')).toBeTruthy()
  expect(container.querySelector('.chat-answer :is(img, script, a)')).toBeNull()
})

test('suggestions fill an editable draft and require explicit submission', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json(defaults))
  vi.stubGlobal('fetch', request)
  render(<Diagnostics online />)
  await screen.findByText('Ollama connected')
  screen.getByRole('heading', { name: 'Ask about your system' })
  screen.getByRole('button', { name: 'Settings' })
  screen.getByText(/Runs locally/)
  screen.getByRole('heading', { name: 'Quick checks' })
  const input = screen.getByRole('textbox') as HTMLTextAreaElement
  expect(input.value).toBe('')
  for (const [label, expected] of [
    ['Slow performance', 'lent'],
    ['Recent errors', 'jurnalul'],
    ['CPU and memory', 'RAM'],
    ['Optimization', 'procesele'],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(input.value).toContain(expected)
    expect(document.activeElement).toBe(input)
  }
  expect(request).toHaveBeenCalledTimes(1)
})

test('keeps output-limited text visible without adding it to follow-up history', async () => {
  const model = 'gemini-helium'
  const request = vi.fn().mockResolvedValueOnce(Response.json({ ...defaults, model, models: [model] }))
    .mockResolvedValueOnce(new Response('{"delta":"First part"}\n{"status":"output_limit","events":[],"answer":null}\n',
      { headers: { 'Content-Type': 'application/x-ndjson' } }))
    .mockResolvedValueOnce(Response.json({ status: 'ok', events: [], answer: 'Done' }))
  vi.stubGlobal('fetch', request)
  render(<Diagnostics online />)
  const ask = await screen.findByText('Ask Gemini')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hello' } })
  fireEvent.click(ask)
  await screen.findByText(/reached its output limit/)
  screen.getByText('First part')
  fireEvent.click(ask)
  await screen.findByText('Done')
  expect(JSON.parse(request.mock.calls[2]![1].body).history).toEqual([])
})

test.each(['output_limit', 'failed', 'timed_out'])('keeps incomplete Ollama text above evidence on %s', async status => {
  const events = [{ name: 'get_memory_info', outcome: 'ok', evidence: 'Synthetic evidence' }]
  const lines = [{ delta: 'Local reply' }, { status, events, answer: null }]
  const request = vi.fn().mockResolvedValueOnce(Response.json(defaults))
    .mockResolvedValueOnce(new Response(lines.map(line => JSON.stringify(line) + '\n').join(''),
      { headers: { 'Content-Type': 'application/x-ndjson' } }))
    .mockResolvedValueOnce(Response.json({ status: 'ok', events: [], answer: 'Done' }))
  vi.stubGlobal('fetch', request)
  render(<Diagnostics online />)
  const ask = await screen.findByText('Ask Ollama')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'RAM' } })
  fireEvent.click(ask)
  await screen.findByText('Incomplete answer')
  const answer = screen.getByText('Local reply')
  const evidence = screen.getByText('Synthetic evidence')
  expect(answer.compareDocumentPosition(evidence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(ask)
  await screen.findByText('Done')
  expect(JSON.parse(request.mock.calls[2]![1].body).history).toEqual([])
})

test('waits for the model until Stop and keeps partial text out of history', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json(defaults))
    .mockImplementationOnce((_url, init: RequestInit) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"delta":"Still generating"}\n'))
        init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason))
      },
    }), { headers: { 'Content-Type': 'application/x-ndjson' } }))
    .mockResolvedValueOnce(Response.json({ status: 'ok', events: [], answer: 'Done' }))
  vi.stubGlobal('fetch', request)
  const { rerender } = render(<Diagnostics online />)
  const ask = await screen.findByText('Ask Ollama')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hello' } })
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  try {
    fireEvent.click(ask)
    await screen.findByText('Still generating')
    expect(timeout).not.toHaveBeenCalled()
  } finally {
    timeout.mockRestore()
  }
  rerender(<Diagnostics online={false} />)
  expect(fireEvent.click(screen.getByRole('button', { name: 'Stop' }))).toBe(false)
  await screen.findByText('Generation stopped.')
  expect(request.mock.calls[1]![1].signal.aborted).toBe(true)
  screen.getByText('Still generating')
  screen.getByText('Incomplete answer')
  rerender(<Diagnostics online />)
  fireEvent.click(screen.getByText('Ask Ollama'))
  await screen.findByText('Done')
  expect(JSON.parse(request.mock.calls[2]![1].body).history).toEqual([])
})

test('keeps multiline drafts editable until Enter sends one question', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json(defaults))
    .mockResolvedValueOnce(Response.json({ status: 'ok', events: [], answer: 'Done' }))
  vi.stubGlobal('fetch', request)
  render(<Diagnostics online />)
  await screen.findByText('Ollama connected')
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'Check CPU' } })
  expect(fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })).toBe(true)
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.change(input, { target: { value: 'Check CPU\nand RAM' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await screen.findByText('Done')
  expect(request).toHaveBeenCalledTimes(2)
  expect(JSON.parse(request.mock.calls[1]![1].body).question).toBe('Check CPU and RAM')
})
