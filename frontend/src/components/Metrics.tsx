import { ArrowDown, ArrowUp, Cpu, HardDrive, MemoryStick, Network, Repeat2, type LucideIcon } from 'lucide-react'
import type { Metrics, RateStatus } from '../types/metrics'

const labels: Record<RateStatus, string> = {
  ok: 'Unavailable',
  warming_up: 'Warming up',
  counter_reset: 'Counter reset',
  invalid_interval: 'Invalid interval',
}

function bytes(value: number) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB']
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index++
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + units[index]
}

function failure(error: string | null) {
  return error === 'access_denied' ? 'Access denied' : 'Unavailable'
}

function Timestamp({ at }: { at: string }) {
  return <time dateTime={at} title={at}>{new Date(at).toISOString().slice(11, 19)} UTC</time>
}

type CardProps = {
  name: string
  icon: LucideIcon
  at: string
  percent?: number | null
  detail: string
}

function Card({ name, icon: Icon, at, percent, detail }: CardProps) {
  return <section className="card">
    <h2><Icon aria-hidden />{name}</h2>
    <div className="reading">{percent == null ? '—' : <>{percent.toFixed(1)}<small>%</small></>}</div>
    <div className="track" aria-hidden><div style={{ width: (percent ?? 0) + '%' }} /></div>
    <p>{detail}</p>
    <Timestamp at={at} />
  </section>
}

function Capacity({ sample, ...props }: Pick<CardProps, 'name' | 'icon'> & {
  sample: Metrics['disk'] | Metrics['memory']['ram']
}) {
  const { value, measured_at, error } = sample
  if (!value || !value.total_bytes) {
    return <Card {...props} at={measured_at} detail={value ? 'No capacity configured' : failure(error)} />
  }
  const used = 'used_bytes' in value ? value.used_bytes : value.total_bytes - value.available_bytes
  return <Card {...props} at={measured_at} percent={100 * used / value.total_bytes}
    detail={bytes(used) + ' of ' + bytes(value.total_bytes) + ' used'} />
}

export function Resources({ data }: { data: Metrics }) {
  const { cpu, memory, disk } = data
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <Card name="CPU" icon={Cpu} at={cpu.measured_at} percent={cpu.value?.usage_percent}
      detail={!cpu.value ? failure(cpu.error) : cpu.value.status === 'ok' ? 'Across all logical CPUs' : labels[cpu.value.status]} />
    <Capacity name="RAM" icon={MemoryStick} sample={memory.ram} />
    <Capacity name="Swap" icon={Repeat2} sample={memory.swap} />
    <Capacity name="Root disk /" icon={HardDrive} sample={disk} />
  </div>
}

function rate(amount: number | null, status: RateStatus) {
  return amount === null ? labels[status] : bytes(amount) + '/s'
}

export function Traffic({ sample }: { sample: Metrics['network'] }) {
  const rows = Object.entries(sample.value?.interfaces ?? {})
  return <section className="traffic">
    <div className="flex flex-wrap items-center justify-between gap-2 p-6">
      <h2><Network aria-hidden />Network traffic</h2>
      <Timestamp at={sample.measured_at} />
    </div>
    {rows.length ? <table aria-label="Network traffic">
      <thead><tr>
        <th>Interface</th>
        <th><ArrowDown aria-hidden />Receive</th>
        <th><ArrowUp aria-hidden />Send</th>
      </tr></thead>
      <tbody>{rows.map(([name, item]) => <tr key={name}>
        <th scope="row">{name}</th>
        <td>{rate(item.received_bytes_per_second, item.status)}</td>
        <td>{rate(item.sent_bytes_per_second, item.status)}</td>
      </tr>)}</tbody>
    </table> : <p className="px-6 pb-6">{sample.error ? failure(sample.error) : 'No interfaces found'}</p>}
  </section>
}
