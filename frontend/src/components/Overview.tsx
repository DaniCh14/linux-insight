import { ArrowDown, ArrowUp, Battery, EthernetPort, HeartPulse, Wifi } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { Metrics } from '../types/metrics'
import type { History } from '../hooks/useMetrics'
import { groupTemperatures } from '../temperatures'
import { AppIcon } from './AppIcon'
import { FirefoxTabs, groupApps } from './Processes'
import { Drives } from './Hardware'
import { bytes, capacityLabel, failure, rate, ResourceCard, Traffic, type Resource } from './Metrics'
import '../styles/overview.css'

function BatteryCard({ sample }: { sample: Metrics['batteries'] }) {
  const battery = sample.value?.[0]
  const level = battery?.charge_percent
  const health = battery?.health_percent
  return (
    <section className="resource overview-battery" title={sample.measured_at}>
      <h2><Battery aria-hidden />Battery</h2>
      <span className="reading">{level == null ? '—' : Number(level.toFixed(1)) + '%'}</span>
      <div className="meter">
        <span className="track"><span style={{ width: Math.min(100, level ?? 0) + '%' }} /></span>
        <span>{battery?.name ?? failure(sample.error)}</span>
        {battery && <span><HeartPulse aria-hidden className="health-icon" />Health {health == null ? '—' : health.toFixed(1) + '%'}</span>}
      </div>
    </section>
  )
}

function Network({ sample }: { sample: Metrics['network'] }) {
  const adapters = sample.value?.interfaces ?? {}
  const names = Object.keys(adapters).filter((name) => name !== 'lo')
  const name = names.find((key) => adapters[key]?.connected && adapters[key]?.model)
    ?? names.find((key) => adapters[key]?.connected) ?? names[0] ?? Object.keys(adapters)[0]
  const link = name ? adapters[name] : null
  const wifi = link?.wireless ?? name?.startsWith('wl')
  const Icon = wifi ? Wifi : EthernetPort
  return (
    <details className="overview-network">
      <summary title="Inspect all network interfaces">
        <b><Icon aria-hidden />{wifi ? 'Wi-Fi' : name ?? 'Network'}</b>
        {link ? <>
          <span>Link <strong>{link.connected === false ? 'Disconnected' : link.speed_bits_per_second
            ? link.speed_bits_per_second / 1e6 + ' Mb/s' : 'Unavailable'}</strong></span>
          <span><ArrowDown aria-hidden />Download <strong>{rate(link.received_bytes_per_second, link.status)}</strong></span>
          <span><ArrowUp aria-hidden />Upload <strong>{rate(link.sent_bytes_per_second, link.status)}</strong></span>
        </> : <span>{failure(sample.error)}</span>}
      </summary>
      <Traffic sample={sample} />
    </details>
  )
}

function TopProcesses({ sample }: { sample: Metrics['processes'] }) {
  const apps = groupApps(sample.value?.rows ?? []).sort((a, b) =>
    (b.cpu_percent ?? -1) - (a.cpu_percent ?? -1) || b.rss_bytes - a.rss_bytes,
  ).slice(0, 5)
  return (
    <section className="overview-processes">
      <h2 title={sample.measured_at}>Top Processes</h2>
      {apps.length ? <table>
        <thead><tr><th>Process</th><th>CPU</th><th>Memory</th></tr></thead>
        <tbody>
          {apps.map((app) => (
            <tr key={app.name}>
              <th scope="row"><span className="app-label">
                <AppIcon name={app.name} executable={app.executable} />{app.name}
              </span></th>
              <td>{app.cpu_percent == null ? '—' : app.cpu_percent.toFixed(1) + '%'}</td>
              <td>{bytes(app.rss_bytes)}</td>
            </tr>
          ))}
        </tbody>
      </table> : <p>{failure(sample.error)}</p>}
    </section>
  )
}

export function Overview({ data, history, order, color, live }: {
  data: Metrics
  history: History
  order: Resource[]
  color: (key: Resource) => string
  live: boolean
}) {
  const temp = groupTemperatures(data.sensors.value).find((g) => g.category === 'CPU')?.primary
  const swap = data.memory.swap
  const [driveName, drive] = Object.entries(data.drives.value?.devices ?? {})[0] ?? []
  const extras = {
    CPU: <span title={temp?.name}>{temp?.value == null ? '—' : temp.value + ' °C'}</span>,
    RAM: <span>Swap {swap.value?.total_bytes
      ? capacityLabel(swap.value.total_bytes - swap.value.available_bytes, swap.value.total_bytes)
      : '—'}</span>,
    'Root disk /': <span title={driveName}>{drive
      ? 'Read ' + rate(drive.read_bps, drive.status) + ' Write ' + rate(drive.write_bps, drive.status)
      : 'I/O unavailable'}</span>,
  }
  return (
    <>
      <div className="overview-grid">
        {order.map((resource) => (
          <div key={resource} style={{ '--accent': color(resource) } as CSSProperties}>
            {resource === 'Battery' ? <BatteryCard sample={data.batteries} /> : (
              <ResourceCard resource={resource} data={data} history={history} extra={extras[resource]}>
                {resource === 'RAM' && <ResourceCard resource="Swap" data={data} history={history} />}
                {resource === 'Root disk /' && <Drives sample={data.drives} />}
              </ResourceCard>
            )}
          </div>
        ))}
      </div>
      <Network sample={data.network} />
      <div className="overview-lists">
        <TopProcesses sample={data.processes} />
        <FirefoxTabs sample={data.processes} live={live} compact />
        <section className="overview-tabs-help">
          <h2>Firefox tabs</h2>
          <p>Enable Linux Insight Tabs in Firefox to see open tabs and available estimates.</p>
        </section>
      </div>
    </>
  )
}
