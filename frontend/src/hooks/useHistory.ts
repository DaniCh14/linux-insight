import { useEffect, useState } from 'react'
import { fetchHistory, type HistoryPage } from '../api/history'

export function useHistory(before: number) {
  const [data, setData] = useState<HistoryPage>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      try {
        const page = await fetchHistory(before, controller.signal)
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
  }, [before])
  return { data, failed }
}
