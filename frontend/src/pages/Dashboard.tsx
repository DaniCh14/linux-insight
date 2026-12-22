import { useEffect, useState, type CSSProperties } from 'react'
import {
  Activity,
  LayoutDashboard,
  ListTree,
  CircuitBoard,
  Settings2,
  RefreshCw,
  Moon,
  Sun,
  ArrowUp,
  ArrowDown,
} from 'lucide-react'
import { ResourceCard, resources, Traffic, type Resource } from '../components/Metrics'
import { Processes } from '../components/Processes'
import { Hardware, Drives } from '../components/Hardware'
import { useMetrics } from '../hooks/useMetrics'

const pages = {
  Overview: LayoutDashboard,
  Processes: ListTree,
  Hardware: CircuitBoard,
  Settings: Settings2,
}
const palette = {
  Mint: ['#5bdfbd', '#00705c'],
  Blue: ['#89baff', '#175bb6'],
  Violet: ['#c1a8ff', '#7642bc'],
  Amber: ['#ffbc80', '#9b4c00'],
  Rose: ['#ff98b7', '#b12859'],
}
type Color = keyof typeof palette
function processLink() {
  const [route, params] = window.location.hash.split('?')
  if (route !== '#processes') return null
  return new URLSearchParams(params).get('search')?.slice(0, 128) ?? ''
}

export function Dashboard() {
  const [initialSearch, setInitialSearch] = useState(processLink)
  const [page, go] = useState<keyof typeof pages>(initialSearch === null ? 'Overview' : 'Processes')
  useEffect(() => {
    function navigate() {
      const search = processLink()
      setInitialSearch(search)
      go(search === null ? 'Overview' : 'Processes')
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const [light, setLight] = useState(false)
  const [interval, setInterval] = useState(1)
  const [order, reorder] = useState<Resource[]>([...resources])
  const [colors, setColors] = useState<Record<Resource, Color>>({
    CPU: 'Mint',
    RAM: 'Blue',
    Swap: 'Violet',
    'Root disk /': 'Amber',
  })
  const { data, history, state, refresh } = useMetrics(interval)
  const status = {
    loading: data ? 'Refreshing measurements…' : 'Loading measurements…',
    fresh: 'Live · Updated every ' + (interval === 1 ? 'second' : interval + ' seconds'),
    stale: 'Stale data · Reconnecting…',
    offline: data ? 'Disconnected · Showing stale data' : 'Disconnected · Local API unavailable',
  }
  function move(index: number, offset: number) {
    const next = [...order]
    next.splice(index + offset, 0, ...next.splice(index, 1))
    reorder(next)
  }
  return (
    <div className={'shell ' + (light ? 'light' : 'dark')}>
      <aside>
        <div className="brand">
          <Activity aria-hidden />
          Linux Insight
        </div>
        <nav aria-label="Dashboard">
          {(Object.keys(pages) as (keyof typeof pages)[]).map((name) => {
            const Icon = pages[name]
            return (
              <button
                key={name}
                aria-current={page === name ? 'page' : undefined}
                onClick={() => {
                  if (processLink() !== null && name !== 'Processes') {
                    window.history.replaceState(
                      null,
                      '',
                      window.location.pathname + window.location.search,
                    )
                    setInitialSearch(null)
                  }
                  go(name)
                }}
              >
                <Icon aria-hidden />
                {name}
              </button>
            )
          })}
        </nav>
        <button className="theme" onClick={() => setLight(!light)}>
          {light ? <Moon aria-hidden /> : <Sun aria-hidden />}
          {light ? 'Dark' : 'Light'} theme
        </button>
      </aside>
      <main>
        <header>
          <div>
            <h1>{page === 'Overview' ? 'System overview' : page}</h1>
            <p role="status" className={state}>
              {status[state]}
            </p>
          </div>
          <button disabled={state === 'loading'} onClick={refresh}>
            <RefreshCw size={17} aria-hidden />
            {state === 'offline' ? 'Retry' : 'Refresh'}
          </button>
        </header>
        {state === 'offline' && (
          <p>Check that the local API is running on 127.0.0.1:8000. Retrying automatically.</p>
        )}
        {page === 'Settings' && (
          <section className="card settings">
            <h2>Display preferences</h2>
            <p>Changes apply to this tab until reload.</p>
            <label>
              Refresh interval
              <select value={interval} onChange={(event) => setInterval(Number(event.target.value))}>
                {[1, 2, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} s
                  </option>
                ))}
              </select>
            </label>
            <h2>Overview panels</h2>
            {order.map((resource, index) => (
              <div className="control" key={resource}>
                <strong style={{ color: palette[colors[resource]][light ? 1 : 0] }}>{resource}</strong>
                <select
                  aria-label={resource + ' color'}
                  value={colors[resource]}
                  onChange={(e) => setColors({ ...colors, [resource]: e.target.value as Color })}
                >
                  {Object.keys(palette).map((color) => (
                    <option key={color}>{color}</option>
                  ))}
                </select>
                {[-1, 1].map((offset) => (
                  <button
                    key={offset}
                    aria-label={'Move ' + resource + (offset === 1 ? ' down' : ' up')}
                    disabled={!order[index + offset]}
                    onClick={() => move(index, offset)}
                  >
                    {offset === 1 ? <ArrowDown /> : <ArrowUp />}
                  </button>
                ))}
              </div>
            ))}
          </section>
        )}
        {data && page === 'Overview' && (
          <>
            <p>
              Last 60 samples · 0–100% usage · Gaps indicate missing readings. Hover or focus and use ← →
              to inspect.
            </p>
            <div className="panels">
              {order.map((resource) => (
                <div
                  key={resource}
                  style={{ '--accent': palette[colors[resource]][light ? 1 : 0] } as CSSProperties}
                >
                  <ResourceCard resource={resource} data={data} history={history} />
                </div>
              ))}
            </div>
            <Traffic sample={data.network} />
            <div className="mt-5">
              <Drives sample={data.drives} />
            </div>
          </>
        )}
        {data && page === 'Hardware' && <Hardware data={data} />}
        {data && page === 'Processes' && (
          <Processes
            key={initialSearch}
            initialSearch={initialSearch ?? ''}
            sample={data.processes}
            live={state === 'fresh'}
          />
        )}
      </main>
    </div>
  )
}
