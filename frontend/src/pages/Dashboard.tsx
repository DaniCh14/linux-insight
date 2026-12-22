import { Activity, RefreshCw } from 'lucide-react'
import { Resources, Traffic } from '../components/Metrics'
import { useMetrics } from '../hooks/useMetrics'

export function Dashboard() {
  const { data, history, state, refresh } = useMetrics()
  const status = {
    loading: data ? 'Refreshing measurements…' : 'Loading measurements…',
    fresh: 'Live · Updated every second',
    stale: 'Stale data · Reconnecting…',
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
      {state === 'offline' && <p className="mb-5">Check that the local API is running on 127.0.0.1:8000. Retrying automatically.</p>}
      {data && <><Resources data={data} history={history} /><Traffic sample={data.network} /></>}
    </main>
  </>
}
