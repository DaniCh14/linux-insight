import { Activity, RefreshCw } from 'lucide-react'
import { Resources, Traffic } from '../components/Metrics'
import { useMetrics } from '../hooks/useMetrics'

export function Dashboard() {
  const { data, state, refresh } = useMetrics()
  const status = {
    loading: data ? 'Refreshing measurements…' : 'Loading measurements…',
    fresh: 'Snapshot ready',
    stale: 'Stale snapshot · Refresh for current readings',
    offline: data ? 'Disconnected · Showing stale data' : 'Disconnected · Local API unavailable',
  }
  return <>
    <header>
      <div className="wrap flex items-center justify-between">
        <div className="flex items-center gap-3 text-lg font-bold"><Activity aria-hidden />Linux Insight</div>
        <span className="text-sm">Local system</span>
      </div>
    </header>
    <main className="wrap">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">System overview</h1>
          <p role="status" className={state}>{status[state]}</p>
        </div>
        <button disabled={state === 'loading'} onClick={refresh}>
          <RefreshCw size={17} aria-hidden />{state === 'offline' ? 'Retry' : 'Refresh'}
        </button>
      </div>
      {state === 'offline' && <p className="mb-5">Check that the local API is running on 127.0.0.1:8000, then retry.</p>}
      {data && <><Resources data={data} /><Traffic sample={data.network} /></>}
    </main>
  </>
}
