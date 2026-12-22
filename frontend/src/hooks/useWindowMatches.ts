import { useEffect, useState } from 'react'
import { windowMatches } from '../api/metrics'

type Result = { query: string; matches: Awaited<ReturnType<typeof windowMatches>> }

export function useWindowMatches(query: string, at: string, live: boolean) {
  const [result, setResult] = useState<Result>()
  useEffect(() => {
    if (!live || !query) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      const matches = await windowMatches(query, controller.signal)
      if (!controller.signal.aborted) setResult({ query, matches })
    }, 200)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query, at, live])
  return live && query && result?.query === query ? result.matches : undefined
}
