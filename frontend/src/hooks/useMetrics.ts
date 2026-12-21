import { useEffect, useState } from 'react'
import { readMetrics } from '../api/metrics'
import type { Metrics } from '../types/metrics'

function needsBaseline(data: Metrics) {
  return data.cpu.value?.status === 'warming_up' ||
    Object.values(data.network.value?.interfaces ?? {}).some(item => item.status === 'warming_up')
}

export function useMetrics() {
  const [data, setData] = useState<Metrics>()
  const [state, setState] = useState<'loading' | 'fresh' | 'stale' | 'offline'>('loading')
  const [request, setRequest] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: number

    async function load(first: boolean) {
      try {
        const snapshot = await readMetrics(signal)
        if (signal.aborted) return
        setData(snapshot)
        if (first && needsBaseline(snapshot)) {
          timer = window.setTimeout(() => load(false), 1000)
          return
        }
        setState('fresh')
        timer = window.setTimeout(() => setState('stale'), 30000)
      } catch {
        if (!signal.aborted) setState('offline')
      }
    }

    void load(true)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [request])

  function refresh() {
    setState('loading')
    setRequest(previous => previous + 1)
  }

  return { data, state, refresh }
}
