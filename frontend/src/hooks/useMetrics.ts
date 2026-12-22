import { useEffect, useState } from 'react'
import { subscribe } from '../api/metrics'
import type { Metrics } from '../types/metrics'

export type History = (Metrics | null)[]

export function append(history: History, sample: Metrics, interrupted: boolean): History {
  const last = history.at(-1)
  if (!last) return [sample]
  const delta = Date.parse(sample.cpu.measured_at) - Date.parse(last.cpu.measured_at)
  if (delta === 0) return history
  const gap = interrupted || delta > 1500 || delta < 0
  return [...history, ...(gap ? [null] : []), sample].slice(-60)
}

export function useMetrics() {
  const [history, setHistory] = useState<History>([])
  const [state, setState] = useState<'loading' | 'fresh' | 'stale' | 'offline'>('loading')
  const [request, setRequest] = useState(0)

  useEffect(() => {
    let close: () => void
    let timer: number
    let delay = 1000
    let interrupted = false

    function disconnect(stale = false) {
      close()
      interrupted = true
      window.clearTimeout(timer)
      setState(stale ? 'stale' : 'offline')
      timer = window.setTimeout(connect, delay)
      delay = Math.min(delay * 2, 30000)
    }

    function connect() {
      timer = window.setTimeout(() => disconnect(), 5000)
      close = subscribe(sample => {
        window.clearTimeout(timer)
        const gap = interrupted
        setHistory(previous => append(previous, sample, gap))
        interrupted = false
        delay = 1000
        setState('fresh')
        timer = window.setTimeout(() => disconnect(true), 5000)
      }, () => disconnect())
    }

    connect()
    return () => {
      close()
      window.clearTimeout(timer)
    }
  }, [request])

  function refresh() {
    setState('loading')
    setRequest(previous => previous + 1)
  }

  return { data: history.at(-1), history, state, refresh }
}
