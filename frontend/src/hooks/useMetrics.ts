import { useEffect, useState, useRef } from 'react'
import { subscribe } from '../api/metrics'
import type { Metrics } from '../types/metrics'

type ChartData = Pick<Metrics, 'cpu' | 'memory' | 'disk' | 'processor' | 'gpu'>
export type History = (ChartData | null)[]

export function append(
  history: History,
  sample: Metrics,
  interrupted: boolean,
  interval = 1,
): History {
  const last = history.at(-1)
  const point = {
    cpu: sample.cpu,
    memory: sample.memory,
    disk: sample.disk,
    processor: sample.processor,
    gpu: sample.gpu,
  }
  if (!last) return [point]
  const delta = Date.parse(sample.cpu.measured_at) - Date.parse(last.cpu.measured_at)
  if (delta === 0) return history
  const gap = interrupted || delta > interval * 1000 + 500 || delta < 0
  return [...history, ...(gap ? [null] : []), point].slice(-60)
}

export function useMetrics(interval = 1) {
  const cadence = useRef(interval)
  useEffect(() => {
    cadence.current = interval
  }, [interval])
  const [data, setData] = useState<Metrics>()
  const [history, setHistory] = useState<History>([])
  const [state, setState] = useState<'loading' | 'fresh' | 'stale' | 'offline'>('loading')
  const [request, setRequest] = useState(0)

  useEffect(() => {
    let close: () => void
    let timer: number
    let delay = 1000
    let interrupted = request > 0
    let previous: number | undefined
    let ticks = 0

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
      close = subscribe(
        (sample) => {
          window.clearTimeout(timer)
          const current = Date.parse(sample.cpu.measured_at)
          const missed = previous !== undefined && (current - previous > 1500 || current < previous)
          if (
            previous === undefined ||
            missed ||
            interrupted ||
            (current !== previous && ++ticks >= cadence.current)
          ) {
            const gap = interrupted || missed
            const stride = previous === undefined ? 1 : Math.max(ticks, 1)
            setData(sample)
            setHistory((history) => append(history, sample, gap, stride))
            ticks = 0
            interrupted = false
          }
          previous = current
          delay = 1000
          setState('fresh')
          timer = window.setTimeout(() => disconnect(true), 5000)
        },
        () => disconnect(),
      )
    }

    connect()
    return () => {
      close()
      window.clearTimeout(timer)
    }
  }, [request])

  function refresh() {
    setState('loading')
    setRequest((previous) => previous + 1)
  }

  return { data, history, state, refresh }
}
