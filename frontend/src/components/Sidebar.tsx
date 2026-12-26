import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  Bell,
  ChevronLeft,
  ChevronRight,
  Cpu,
  HardDrive,
  LayoutGrid,
  Monitor,
  MessageCircle,
  Moon,
  RefreshCw,
  Search,
  Server,
  Settings,
  Sun,
  Zap,
} from 'lucide-react'
import type { useMetrics } from '../hooks/useMetrics'
import { useHistory } from '../hooks/useHistory'
import { BootTime } from './Hardware'

const groups = [
  [
    'System',
    [
      ['Overview', LayoutGrid],
      ['History & Alerts', Bell],
      ['Processes', Activity],
      ['Services', Server],
      ['Diagnostics', MessageCircle],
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
export type Page = (typeof groups)[number][1][number][0]
type MetricsState = ReturnType<typeof useMetrics>
type Props = Pick<MetricsState, 'data' | 'state' | 'refresh'> & {
  page: Page
  navigate: (page: Page) => void
  light: boolean
  toggleTheme: () => void
  liveText: string
}

function positionPreview(button: HTMLButtonElement) {
  const rail = button.closest('.sidebar-collapsed')
  if (!rail) return
  const { top, height } = button.getBoundingClientRect()
  const center = top + height / 2 - rail.getBoundingClientRect().top
  button.style.setProperty('--preview-center', center + 'px')
}

function AlertCount() {
  const { data, failed } = useHistory(10000)
  const count = data?.alerts.length
  if (!count || failed) return null
  return (
    <span className="nav-alert" title={count + ' recent session alerts'}>
      {count}
    </span>
  )
}

function SessionTime({ data }: { data: NonNullable<MetricsState['data']> }) {
  const seconds = data.processor.value?.uptime_seconds
  const sample = new Date(data.cpu.measured_at)
  const minutes = sample.getHours() * 60 + sample.getMinutes()
  const uptime =
    seconds == null
      ? 'Uptime unavailable'
      : Math.floor(seconds / 3600) + 'h ' + (Math.floor(seconds / 60) % 60) + 'm uptime'
  return (
    <div className="session-time">
      <div>
        <strong>{uptime}</strong>
        <BootTime processor={data.processor} compact />
      </div>
      <time title="Local sample time" dateTime={data.cpu.measured_at}>
        {sample.toLocaleTimeString('en-GB')}
      </time>
      <div className="day-track" title="Local day elapsed">
        <div style={{ width: (minutes / 1440) * 100 + '%' }} />
      </div>
    </div>
  )
}

export function Sidebar({
  page,
  navigate,
  data,
  state,
  refresh,
  light,
  toggleTheme,
  liveText,
}: Props) {
  const [compact, collapse] = useState(false)
  const [query, search] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const nav = useRef<HTMLElement>(null)
  const match = query.trim().toLowerCase()
  const items = groups
    .map(([group, links]) => ({
      group,
      links: links.filter(
        ([name]) => (name !== 'Settings' || match) && name.toLowerCase().includes(match),
      ),
    }))
    .filter(({ links }) => links.length)
  function open(name: Page) {
    search('')
    navigate(name)
    input.current?.blur()
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault()
        collapse(false)
        requestAnimationFrame(() => {
          input.current?.focus()
          input.current?.select()
        })
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  return (
    <aside
      className={'topbar' + (compact ? ' sidebar-collapsed' : '')}
      onMouseOver={(event) => {
        const button = (event.target as Element).closest('button')
        if (button) positionPreview(button)
      }}
      onFocus={(event) => {
        if (event.target instanceof HTMLButtonElement) positionPreview(event.target)
      }}
      onScrollCapture={() => {
        nav.current
          ?.querySelectorAll<HTMLButtonElement>('button:hover, button:focus-visible')
          .forEach(positionPreview)
      }}
    >
      <div className="brand">
        <Activity size={32} />
        <div>
          Linux Insight
          {state === 'fresh' && <p role="status">{liveText}</p>}
        </div>
      </div>
      <button
        className="collapse-rail"
        aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={!compact}
        onClick={() => {
          search('')
          collapse(!compact)
        }}
      >
        {compact ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
      </button>
      <label className="quick-jump">
        <Search size={16} aria-hidden />
        <input
          ref={input}
          type="search"
          placeholder="Quick jump..."
          aria-label="Quick jump"
          aria-keyshortcuts="Control+k Meta+k"
          value={query}
          onChange={(event) => {
            search(event.target.value)
            if (nav.current) nav.current.scrollTop = 0
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              search('')
              event.currentTarget.blur()
            }
            if (event.key === 'Enter' && items[0]?.links[0]) open(items[0].links[0][0])
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              nav.current?.querySelector('button')?.focus()
            }
          }}
        />
        <kbd>Ctrl K</kbd>
      </label>
      <nav aria-label="Dashboard" ref={nav}>
        {!items.length && <p role="status">No matching pages</p>}
        {items.map(({ group, links }) => (
          <div key={group}>
            <small>{group}</small>
            <div className="nav-group">
              {links.map(([name, Icon]) => (
                <button
                  key={name}
                  title={compact ? undefined : name}
                  aria-label={name}
                  aria-current={page === name ? 'page' : undefined}
                  onClick={() => open(name)}
                >
                  <span className="nav-icon">
                    <Icon size={16} aria-hidden />
                  </span>
                  <span className="nav-label">{name}</span>
                  {name === 'History & Alerts' && state === 'fresh' && <AlertCount />}
                  {page === name && <ChevronRight className="nav-arrow" size={16} aria-hidden />}
                </button>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <footer>
        <div className="rail-tools">
          {!match && (
            <button
              title={compact ? undefined : 'Settings'}
              aria-label="Settings"
              aria-current={page === 'Settings' ? 'page' : undefined}
              onClick={() => open('Settings')}
            >
              <Settings aria-hidden />
              <span className="sr-only">Settings</span>
            </button>
          )}
          {state !== 'offline' && (
            <button
              title={compact ? undefined : 'Refresh'}
              aria-label="Refresh"
              disabled={state === 'loading'}
              onClick={refresh}
            >
              <RefreshCw aria-hidden />
              <span>Refresh</span>
            </button>
          )}
          <button
            title={compact ? undefined : light ? 'Dark theme' : 'Light theme'}
            aria-label={light ? 'Dark theme' : 'Light theme'}
            onClick={toggleTheme}
          >
            {light ? <Moon aria-hidden /> : <Sun aria-hidden />}
            <span>{light ? 'Dark' : 'Light'} theme</span>
          </button>
        </div>
        {data && <SessionTime data={data} />}
      </footer>
    </aside>
  )
}
