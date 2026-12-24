import { useEffect, useState } from 'react'
import { inspect, messages, type Query, type Result } from '../api/services'

export function useInspection(query: Query | string | null) {
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    inspect(query, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        if (data.status === 'ok') setResult(data)
        else setError(messages[data.status])
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Disconnected or invalid response. Try again.')
      })
    return () => controller.abort()
  }, [query])
  return { result, error }
}
