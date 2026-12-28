import { useState } from 'react'
import { ArrowDown, ArrowUp, Cable, Wifi, WifiOff } from 'lucide-react'
import type { Metrics, RateStatus } from '../types/metrics'
import { bytes, failure, rate } from './Metrics'
import '../styles/storage.css'

const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
function capacity(value?: number | null) {
  if (!value) return 'Unavailable'
  return value >= 1e12 ? decimal.format(value / 1e12) + ' TB' : decimal.format(value / 1e9) + ' GB'
}

function DeviceName({
  names,
  name,
  label,
  select,
}: {
  names: string[]
  name: string | undefined
  label: string
  select: (value: string) => void
}) {
  if (!name) return null
  return (
    <>
      {' '}
      ·{' '}
      {names.length === 1 ? (
        name
      ) : (
        <select aria-label={label} value={name} onChange={(event) => select(event.target.value)}>
          {names.map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
      )}
    </>
  )
}

function Details({ title, rows }: { title: string; rows: [string, string | undefined][] }) {
  return (
    <section className="storage-details">
      <h2>{title}</h2>
      <dl>
        {rows.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value || 'Unavailable'}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Activity({
  title,
  status,
  incoming,
  outgoing,
  network = false,
}: {
  title: string
  status?: RateStatus
  incoming?: number | null
  outgoing?: number | null
  network?: boolean
}) {
  function reading(value?: number | null) {
    if (value == null) return <span>{rate(null, status ?? 'ok')}</span>
    const [amount, unit] = rate(value, 'ok').split(' ')
    return (
      <span>
        <strong>{amount}</strong> {unit}
      </span>
    )
  }
  return (
    <section className="storage-activity">
      <h2>{title}</h2>
      <div>
        <div>
          <ArrowDown aria-hidden />
          {network ? 'Download' : 'Read'}
          {reading(incoming)}
        </div>
        <div>
          <ArrowUp aria-hidden />
          {network ? 'Upload' : 'Write'}
          {reading(outgoing)}
        </div>
      </div>
    </section>
  )
}

export function StorageNetwork({ data }: { data: Metrics }) {
  const [driveChoice, chooseDrive] = useState('')
  const [adapterChoice, chooseAdapter] = useState('')
  const devices = data.drives.value?.devices ?? {}
  const drives = Object.keys(devices)
  const diskName = drives.includes(driveChoice) ? driveChoice : drives[0]
  const drive = diskName ? devices[diskName] : undefined
  const model = drive?.model
  const nvme = diskName?.startsWith('nvme')
  const wd = model?.match(/^(WD PC SN5000S)\s+(\S+)$/i)
  const disk = data.disk.value
  const used = disk?.total_bytes ? (disk.used_bytes / disk.total_bytes) * 100 : null

  const interfaces = data.network.value?.interfaces ?? {}
  const names = Object.keys(interfaces)
  const hardware = names.filter((key) => key !== 'lo')
  const adapter = names.includes(adapterChoice)
    ? adapterChoice
    : (hardware.find((key) => interfaces[key]?.connected && interfaces[key]?.model) ??
      hardware.find((key) => interfaces[key]?.connected) ??
      hardware[0] ??
      names[0])
  const link = adapter ? interfaces[adapter] : undefined
  const wifi = link?.wireless ?? adapter?.startsWith('wl')
  const parts = link?.model?.split(' · ') ?? []
  const pci = parts.find((part) => /^[\da-f]{4}:[\da-f]{4}$/i.test(part))
  const driver = parts.find((part) => part !== pci)
  const mediatek = pci?.toUpperCase() === '14C3:7922'
  const speed = link?.speed_bits_per_second
  const connected = link?.connected
  const Icon = wifi ? (connected === false ? WifiOff : Wifi) : Cable

  return (
    <div className="storage-columns">
      <section>
        <div className="storage-device" title={data.drives.measured_at}>
          <img src="/ssd.webp" alt="" />
          <div>
            <h2>
              {wd?.[1] ?? model ?? (drive ? 'Solid-state drive' : failure(data.drives.error))}
            </h2>
            {nvme ? 'NVMe SSD' : 'SSD'}
            <DeviceName names={drives} name={diskName} label="Drive" select={chooseDrive} />
          </div>
        </div>
        <div className="storage-main" title={data.disk.measured_at}>
          Root partition <span className="storage-root">/</span>
          {disk && used != null ? (
            <>
              <div className="storage-number">
                <strong>{used.toFixed(1)}%</strong> used
              </div>
              <div
                className="storage-bar"
                role="meter"
                aria-label="Root partition usage"
                aria-valuenow={Number(used.toFixed(1))}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div style={{ width: Math.min(used, 100) + '%' }} />
              </div>
              <div className="storage-space">
                <span>
                  {bytes(disk.used_bytes)} of {bytes(disk.total_bytes)}
                </span>
                <span>{bytes(disk.available_bytes)} free</span>
              </div>
            </>
          ) : (
            <div>{failure(data.disk.error)}</div>
          )}
        </div>
        <Activity
          title="Disk activity"
          status={drive?.status}
          incoming={drive?.read_bps}
          outgoing={drive?.write_bps}
        />
        <Details
          title="Drive details"
          rows={[
            ['Capacity', capacity(drive?.capacity_bytes)],
            ['Form factor', wd?.[2] === 'SDEQNSJ-1T00-1014' ? 'M.2 2280' : undefined],
            ['Model', wd?.[2] ?? model ?? undefined],
          ]}
        />
      </section>
      <section>
        <div className="storage-device" title={data.network.measured_at}>
          {wifi ? <img src="/wifi.webp" alt="" /> : <Cable aria-hidden />}
          <div>
            <h2>
              {mediatek
                ? 'MediaTek MT7922'
                : (driver ?? (link ? 'Network adapter' : failure(data.network.error)))}
            </h2>
            {mediatek ? 'Wi-Fi 6E' : wifi ? 'Wi-Fi' : adapter === 'lo' ? 'Loopback' : 'Network'}
            <DeviceName
              names={names}
              name={adapter}
              label="Network adapter"
              select={chooseAdapter}
            />
          </div>
        </div>
        <div className="storage-main" title={data.network.measured_at}>
          Link speed
          <div className="storage-speed">
            <div className="storage-number">
              {speed == null ? (
                'Unavailable'
              ) : (
                <>
                  <strong>{decimal.format(speed / 1e6)}</strong> Mb/s
                </>
              )}
            </div>
            {link && (
              <span data-connected={connected}>
                <Icon aria-hidden />
                {connected == null ? 'State unknown' : connected ? 'Connected' : 'Disconnected'}
              </span>
            )}
          </div>
        </div>
        <Activity
          title="Network traffic"
          network
          status={link?.status}
          incoming={link?.received_bytes_per_second}
          outgoing={link?.sent_bytes_per_second}
        />
        <Details
          title="Adapter details"
          rows={[
            ['Interface', mediatek ? 'PCIe' : pci ? 'PCI' : undefined],
            ['Driver', driver],
            ['PCI ID', pci],
          ]}
        />
      </section>
    </div>
  )
}
