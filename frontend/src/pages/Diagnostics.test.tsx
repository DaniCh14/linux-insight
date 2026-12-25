import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Diagnostics } from '../components/Diagnostics'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('asks only on submit, lists executed tools and clears old results', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({
    status: 'partial',
    events: [
      { name: 'get_cpu_usage', outcome: 'ok', evidence: '12:00 UTC 42%' },
      { name: 'get_gpu_stats', outcome: 'unavailable', evidence: '' },
    ],
    answer: { hypothesis: 'Possible load', missing: 'GPU', next_check: 'Review history' },
  })).mockRejectedValueOnce(new Error())
  vi.stubGlobal('fetch', request)
  const { rerender } = render(<Diagnostics online={false} />)
  const input = screen.getByRole('textbox')
  const ask = screen.getByRole('button', { name: 'Ask Ollama' })
  fireEvent.change(input, { target: { value: 'CPU and GPU' } })
  fireEvent.click(ask)
  rerender(<Diagnostics online />)
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(ask)
  await screen.findByText('get_cpu_usage')
  screen.getByText('12:00 UTC 42%')
  screen.getByText(/· unavailable/)
  screen.getByText('Review history')
  expect(request.mock.calls[0]![1].body).toBe('{"question":"CPU and GPU"}')
  fireEvent.click(ask)
  await screen.findByText(/Could not reach/)
  expect(screen.queryByText('Review history')).toBeNull()
})
