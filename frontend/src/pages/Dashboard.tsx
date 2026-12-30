import { HardwareMonitor } from '../components/HardwareMonitor'
import { useEffect, useState, type CSSProperties } from 'react'
import { SlidersHorizontal, GripVertical, ArrowUp, ArrowDown } from 'lucide-react'
import { Diagnostics } from '../components/Diagnostics'
import { AISettings } from '../components/AISettings'
import { ResourceCard, resources, Traffic, type Resource } from '../components/Metrics'
import { Processes, FirefoxTabs } from '../components/Processes'
import { Thermals } from '../components/Thermals'
import { BootTime, Drives, systemSummary } from '../components/Hardware'
import { Services } from '../components/Services'
import { History } from '../components/History'
import { Sidebar, type Page } from '../components/Sidebar'
import { useMetrics } from '../hooks/useMetrics'

const titles: Partial<Record<Page, string>> = {
  Settings: 'Settings & Preferences',
  'Power & Thermals': 'Power & Thermals · Sensors',
  'Storage & Disks': 'Storage & Network',
}
const palette = {
  Neutral: ['#ededed', '#202020'],
  Mint: ['#5bdfbd', '#00705c'],
  Blue: ['#43c5db', '#175bb6'],
  Violet: ['#c1a8ff', '#7642bc'],
  Amber: ['#ffbc80', '#9b4c00'],
  Rose: ['#ff98b7', '#b12859'],
} as const

type Color = keyof typeof palette
function processLink() {
  const [route, params] = window.location.hash.split('?')
  if (route !== '#processes') return null
  return new URLSearchParams(params).get('search')?.slice(0, 128) ?? ''
}

export function Dashboard() {
  const [initialSearch, setInitialSearch] = useState(processLink)
  const [page, go] = useState<Page>(initialSearch === null ? 'Overview' : 'Processes')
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
  const thermal = page === 'Power & Thermals' && data
  const monitor = page === 'CPU & RAM' || page === 'GPU & Graphics' || page === 'Storage & Disks'
  const status = {
    loading: data ? 'Refreshing measurements…' : 'Loading measurements…',
    fresh: 'Live · Every ' + interval + ' s',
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
      <Sidebar
        page={page}
        data={data}
        state={state}
        liveText={status.fresh}
        refresh={refresh}
        light={light}
        toggleTheme={() => setLight(!light)}
        navigate={(name) => {
          if (processLink() !== null && name !== 'Processes') {
            window.history.replaceState(null, '', window.location.pathname + window.location.search)
            setInitialSearch(null)
          }
          document.documentElement.scrollTop = 0
          go(name)
        }}
      />
      <main className={page === 'Diagnostics' ? 'diagnostics-page' : (monitor || thermal) && data ? 'monitor-page' : undefined}>
        {monitor && data && (
          <HardwareMonitor
            key={page}
            page={page}
            data={data}
            history={history}
            status={state === 'fresh' ? 'Live' : status[state]}
            retry={state === 'offline' ? refresh : undefined}
          />
        )}
        {page !== 'Diagnostics' && !thermal && !(monitor && data) && <header>
          <h1>
            {titles[page] ?? page}
          </h1>
          {page === 'Settings' && <p>Changes apply to this tab until reload.</p>}
          {page === 'Processes' && data?.processes.value && (
            <p>{data.processes.value.rows.length} active processes</p>
          )}
          {data && page === 'Overview' && (
            <p>
              {systemSummary(data.processor)}
              {data.processor.value?.booted_at && (
                <>
                  {' '}
                  · <BootTime processor={data.processor} />
                </>
              )}
            </p>
          )}
          {state !== 'fresh' && (
            <p role="status" className={state}>
              {status[state]}
            </p>
          )}
          {state === 'offline' && <button onClick={refresh}>Retry</button>}
        </header>}
        {page !== 'Diagnostics' && state === 'offline' && (
          <p>Check that the local API is running on 127.0.0.1:8000. Retrying automatically.</p>
        )}
        {page === 'Settings' && (
          <div className="settings">
            <AISettings />
            <section className="card">
              <h2>
                <SlidersHorizontal /> Display Preferences
              </h2>
              <label>
                Refresh interval
                <select
                  value={interval}
                  onChange={(event) => setInterval(Number(event.target.value))}
                >
                  {[1, 2, 5, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} s
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Light theme
                <input
                  type="checkbox"
                  checked={light}
                  onChange={(e) => setLight(e.target.checked)}
                />
              </label>
            </section>
            <section className="card">
              <h2>
                <GripVertical /> Overview Panel Colors & Ordering
              </h2>
              {order.map((resource, index) => (
                <div className="control" key={resource}>
                  <strong style={{ color: palette[colors[resource]][light ? 1 : 0] }}>
                    {resource}
                  </strong>
                  <select
                    style={{ borderLeft: '18px solid ' + palette[colors[resource]][light ? 1 : 0] }}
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
          </div>
        )}
        {data && page === 'Overview' && (
          <>
            <div className="resources">
              {order.map((resource) => (
                <div
                  key={resource}
                  style={{ '--accent': palette[colors[resource]][light ? 1 : 0] } as CSSProperties}
                >
                  <ResourceCard resource={resource} data={data} history={history} />
                </div>
              ))}
            </div>
            <FirefoxTabs sample={data.processes} live={state === 'fresh'} compact />
            <Traffic sample={data.network} />
            <Drives sample={data.drives} />
          </>
        )}
        {page === 'History & Alerts' && <History />}
        {page === 'Services' && <Services online={state === 'fresh'} />}
        <Diagnostics active={page === 'Diagnostics'} online={state === 'fresh'} retry={state === 'offline' ? refresh : undefined} />
        {thermal && (
          <Thermals
            data={thermal}
            status={state === 'fresh' ? undefined : status[state]}
            retry={state === 'offline' ? refresh : undefined}
          />
        )}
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
