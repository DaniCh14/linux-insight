import { metrics, type Metrics } from '../types/metrics'

export function subscribe(onSample: (sample: Metrics) => void, onDisconnect: () => void) {
  const socket = new WebSocket('ws://127.0.0.1:8000/api/v1/metrics/live')
  socket.onmessage = event => {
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
