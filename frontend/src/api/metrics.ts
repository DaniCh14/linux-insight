import { metrics, type Metrics } from '../types/metrics'

export function subscribe(onSample: (sample: Metrics) => void, onDisconnect: () => void) {
  const socket = new WebSocket('ws://127.0.0.1:8000/api/v1/metrics/live')
  socket.onmessage = (event) => {
    let sample: Metrics
    try {
      sample = metrics.parse(JSON.parse(event.data))
    } catch {
      onDisconnect()
      return
    }
    onSample(sample)
  }
  socket.onclose = onDisconnect
  return () => {
    socket.onclose = socket.onmessage = null
    socket.close()
  }
}

const results = {
  unauthorized: 'Check the control code in the API terminal.',
  denied: 'Permission denied.',
  stale: 'Selection changed or confirmation expired.',
  pending: 'Termination pending.',
  exited: 'Process exited.',
  unavailable: 'Process control unavailable.',
  busy: 'Another action is in progress.',
  invalid: 'Invalid selection.',
}

export async function stop(row: import('../types/metrics').ProcessRow, force: boolean, code: string) {
  const { name, pid, start } = row
  try {
    const response = await fetch('http://127.0.0.1:8000/api/v1/processes/stop', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ name, pid, start, action: force ? 'force' : 'end', confirmed: true, code }),
    })
    const { status } = await response.json()
    if (response.ok && typeof status === 'string' && Object.hasOwn(results, status)) {
      return { message: results[status as keyof typeof results], pending: status === 'pending' }
    }
  } catch {
    /* Never retry a signal automatically. */
  }
  return { message: 'Could not verify the outcome. Check the process list.', pending: false }
}
