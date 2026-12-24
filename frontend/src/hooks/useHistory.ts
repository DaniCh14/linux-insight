import { useEffect, useState } from 'react'
import { fetchHistory, type HistoryPage, type Period } from '../api/history'

export function useHistory(period: Period) {
  const [data, setData] = useState<HistoryPage>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      try {
        const page = await fetchHistory(period, controller.signal)
        if (!controller.signal.aborted) {
          setData(page)
          setFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void refresh()
    const timer = setInterval(refresh, 10000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [period])
  return { data, failed }
}
