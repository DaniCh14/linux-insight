import { useEffect, useState, type CSSProperties } from 'react'
import {
  Activity,
  Server,
  History as HistoryIcon,
  House,
  Cpu,
  Monitor,
  HardDrive,
  Zap,
  Settings,
  SlidersHorizontal,
  GripVertical,
  RefreshCw,
  Moon,
  Sun,
  ArrowUp,
  ArrowDown,
} from 'lucide-react'
import { ResourceCard, resources, Traffic, type Resource } from '../components/Metrics'
import { Processes, FirefoxTabs } from '../components/Processes'
import { BootTime, Hardware, Drives, systemSummary, formatUptime } from '../components/Hardware'
import { Services } from '../components/Services'
import { History } from '../components/History'
import { useMetrics } from '../hooks/useMetrics'

const groups = [
  [
    'System',
    [
      ['Overview', House],
      ['History & Alerts', HistoryIcon],
      ['Processes', Activity],
      ['Services & Logs', Server],
    ],
  ],
  [
    'Hardware',
    [
      ['CPU & RAM', Cpu],
      ['GPU & Graphics', Monitor],
      ['Storage & Disks', HardDrive],
      ['Power & Thermals', Zap],
    ],
  ],
  ['Preferences', [['Settings', Settings]]],
] as const
type Page = (typeof groups)[number][1][number][0]
const titles: Partial<Record<Page, string>> = {
  Settings: 'Settings & Preferences',
  'Power & Thermals': 'Power & Thermals · Sensors',
  'CPU & RAM': 'Hardware · CPU & RAM',
  'Storage & Disks': 'Storage & Disks · Network',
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
  const [alertAt, setAlertAt] = useState<number>()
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
      <div className="topbar">
        <div className="brand">
          <Activity size={32} />
          <div>
            Linux Insight
            {state === 'fresh' && <p role="status">{status[state]}</p>}
          </div>
        </div>
        <nav aria-label="Dashboard">
          {groups.map(([group, links]) => (
            <div key={group}>
              <small>{group}</small>
              {links.map(([name, Icon]) => {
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
                      document.documentElement.scrollTop = 0
                      setAlertAt(undefined)
                      go(name)
                    }}
                  >
                    <Icon size={17} aria-hidden />
                    {name}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>
        <footer>
          {state !== 'offline' && (
            <button disabled={state === 'loading'} onClick={refresh}>
              <RefreshCw size={15} aria-hidden />
              Refresh
            </button>
          )}
          <button className="theme" onClick={() => setLight(!light)}>
            {light ? <Moon aria-hidden /> : <Sun aria-hidden />}
            {light ? 'Dark' : 'Light'} theme
          </button>
          {data && (
            <small>
              Uptime · {formatUptime(data.processor.value?.uptime_seconds ?? null)}
              <BootTime processor={data.processor} />
            </small>
          )}
        </footer>
      </div>
      <main>
        <header>
          <h1>{titles[page] ?? page}</h1>
          {page === 'Settings' && <p>Changes apply to this tab until reload.</p>}
          {page === 'Processes' && data?.processes.value && (
            <p>{data.processes.value.rows.length} active processes</p>
          )}
          {data && (page === 'Overview' || page === 'CPU & RAM') && (
            <p>
              {systemSummary(data.processor, page === 'Overview')}
              {page === 'Overview' && data.processor.value?.booted_at && (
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
        </header>
        {state === 'offline' && (
          <p>Check that the local API is running on 127.0.0.1:8000. Retrying automatically.</p>
        )}
        {page === 'Settings' && (
          <div className="settings">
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
        {page === 'History & Alerts' && (
          <History onLogs={at => {
            setAlertAt(at)
            go('Services & Logs')
            document.documentElement.scrollTop = 0
          }} />
        )}
        {page === 'Services & Logs' && <Services alertAt={alertAt} online={state === 'fresh'} />}
        {data && page !== 'Services & Logs' && page !== 'History & Alerts' && page !== 'Overview' && page !== 'Settings' && page !== 'Processes' && (
          <Hardware
            page={page}
            data={data}
            history={history}
            color={palette[colors.CPU][light ? 1 : 0]}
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
