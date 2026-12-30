import { useEffect, useRef, useState } from 'react'
import { aiSettings, type AICommand, type AIState } from '../api/diagnostics'

export function useAISettings(active = true) {
  const [data, setData] = useState<AIState>()
  const [action, setAction] = useState<AICommand['action'] | 'error'>('read')
  const [busy, setBusy] = useState(true)
  const controller = useRef<AbortController | null>(null)

  async function update(command: AICommand) {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setAction(command.action)
    try {
      const result = await aiSettings(command, request.signal)
      if (!request.signal.aborted) setData(result)
    } catch {
      if (!request.signal.aborted) setAction('error')
    } finally {
      if (!request.signal.aborted) setBusy(false)
    }
  }

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => void update({ action: 'read' }), 0)
    return () => {
      window.clearTimeout(timer)
      controller.current?.abort()
    }
  }, [active])

  const ready = !busy && action !== 'error' && data?.enabled &&
    (data.status === 'ready' || data.status === 'tested') && data.models.includes(data.model)
  return { data, action, busy, update, ready }
}
