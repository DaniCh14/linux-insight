import { Chart } from './Chart'
import type { History } from '../hooks/useMetrics'
import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, Cpu, MemoryStick, HardDrive } from 'lucide-react'
import type { Metrics, RateStatus } from '../types/metrics'

const labels: Record<RateStatus, string> = {
  ok: 'Unavailable',
  warming_up: 'Warming up',
  counter_reset: 'Counter reset',
  invalid_interval: 'Invalid interval',
}

export function cpuCounts(info: Metrics['processor']['value']) {
  if (!info?.cores.length) return ''
  const logical = info.cores.length
  const physical = info.physical_cores
  return [
    physical && physical + (physical === 1 ? ' physical core' : ' physical cores'),
    logical + (logical === 1 ? ' logical CPU' : ' logical CPUs'),
  ].filter(Boolean).join(' · ')
}

export function capacityLabel(used: number, total: number) {
  const unit = bytes(total)
  const amount = used === 0 ? '0' : bytes(used)
  const suffix = ' ' + unit.split(' ')[1]
  return (amount.endsWith(suffix) ? amount.slice(0, -suffix.length) : amount) + ' of ' + unit
}

export function bytes(value: number) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB']
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index++
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + units[index]
}

export function failure(error: string | null) {
  return error === 'access_denied' ? 'Access denied' : 'Unavailable'
}

export function Timestamp({ at }: { at: string }) {
  return (
    <time dateTime={at} title={at}>
      {new Date(at).toISOString().slice(11, 19)} UTC
    </time>
  )
}

type CardProps = {
  trend: (number | null)[]
  times: string[]
  name: string
  at: string
  detail: string
  extra?: ReactNode
  children?: ReactNode
}

function Card({ name, at, detail, trend, times, extra, children }: CardProps) {
  const percent = trend.at(-1)
  return (
    <section className="resource">
      <details>
        <summary title={'Inspect ' + name + ' history'}>
          <h2>
            {extra && (name === 'CPU' ? <Cpu aria-hidden /> : name === 'RAM' ? <MemoryStick aria-hidden /> : <HardDrive aria-hidden />)}
            {name === 'Root disk /' ? 'Storage' : name}
          </h2>
          <span className="meter">
            <span className="track">
              <span style={{ width: (percent ?? 0) + '%' }} />
            </span>
            <span>{detail}</span>
            {extra}
          </span>
          <span className="reading">
            {percent == null ? (
              '—'
            ) : (
              <>
                {percent.toFixed(1)}
                <small>%</small>
              </>
            )}
          </span>
        </summary>
        <Chart name={name} points={trend.map((value, i) => ({ value, at: times[i]! }))} />
        <div className="caption">
          <span>Last 60 samples · Hover or use ← → to inspect</span>
          <Timestamp at={at} />
        </div>
        {children}
      </details>
      <div
        className="sr-only"
        role="img"
        aria-label={
          name +
          ' usage history in percent, oldest first. ' +
          trend.map((value) => (value == null ? 'gap' : value.toFixed(1))).join(', ')
        }
      ></div>
    </section>
  )
}

function Capacity({
  sample,
  ...props
}: Pick<CardProps, 'name' | 'trend' | 'times' | 'extra' | 'children'> & {
  sample: Metrics['disk'] | Metrics['memory']['ram']
}) {
  const { value, measured_at, error } = sample
  if (!value || !value.total_bytes) {
    return (
      <Card
        {...props}
        at={measured_at}
        detail={value ? 'No capacity configured' : failure(error)}
      />
    )
  }
  const used = usedBytes(value)
  return (
    <Card
      {...props}
      at={measured_at}
      detail={props.extra ? capacityLabel(used, value.total_bytes) : bytes(used) + ' of ' + bytes(value.total_bytes) + ' used'}
    />
  )
}

type StorageValue = Metrics['disk']['value'] | Metrics['memory']['ram']['value']

function usedBytes(value: NonNullable<StorageValue>) {
  return 'used_bytes' in value ? value.used_bytes : value.total_bytes - value.available_bytes
}

function usage(value: StorageValue | undefined) {
  return value?.total_bytes ? (100 * usedBytes(value)) / value.total_bytes : null
}

export const resources = ['CPU', 'RAM', 'Root disk /', 'Battery'] as const
export type Resource = (typeof resources)[number]
export function ResourceCard({
  data,
  history,
  resource,
  ...content
}: {
  data: Metrics
  history: History
  extra?: ReactNode
  children?: ReactNode
  resource: Exclude<Resource, 'Battery'> | 'Swap'
}) {
  const { cpu, memory, disk } = data
  const times = history.map((m) => m?.cpu.measured_at ?? '')
  switch (resource) {
    case 'CPU':
      return (
        <Card
          {...content}
          times={times}
          name="CPU"
          at={cpu.measured_at}
          trend={history.map((m) => m?.cpu.value?.usage_percent ?? null)}
          detail={
            !cpu.value
              ? failure(cpu.error)
              : cpu.value.status === 'ok'
                ? cpuCounts(data.processor.value) || 'Across all logical CPUs'
                : labels[cpu.value.status]
          }
        />
      )
    case 'RAM':
      return (
        <Capacity
          {...content}
          times={times}
          name="RAM"
          sample={memory.ram}
          trend={history.map((m) => usage(m?.memory.ram.value))}
        />
      )
    case 'Swap':
      return (
        <Capacity
          {...content}
          times={times}
          name="Swap"
          sample={memory.swap}
          trend={history.map((m) => usage(m?.memory.swap.value))}
        />
      )
    case 'Root disk /':
      return (
        <Capacity
          {...content}
          times={times}
          name="Root disk /"
          sample={disk}
          trend={history.map((m) => usage(m?.disk.value))}
        />
      )
  }
}

export function rate(amount: number | null, status: RateStatus) {
  return amount === null ? labels[status] : bytes(amount) + '/s'
}

export function Traffic({ sample }: { sample: Metrics['network'] }) {
  const rows = Object.entries(sample.value?.interfaces ?? {})
  return (
    <section className="traffic">
      <div className="section-title">
        <h2>Network traffic</h2>
        <Timestamp at={sample.measured_at} />
      </div>
      {rows.length ? (
        <table aria-label="Network traffic">
          <thead>
            <tr>
              <th>Interface</th>
              <th>Link speed</th>
              <th>
                <ArrowDown aria-hidden />
                Receive
              </th>
              <th>
                <ArrowUp aria-hidden />
                Send
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, item]) => (
              <tr key={name}>
                <th scope="row">
                  {name}
                  <p>{item.model}</p>
                </th>
                <td>
                  {item.speed_bits_per_second
                    ? item.speed_bits_per_second / 1e6 + ' Mb/s'
                    : 'Unavailable'}
                </td>
                <td>{rate(item.received_bytes_per_second, item.status)}</td>
                <td>{rate(item.sent_bytes_per_second, item.status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">{sample.error ? failure(sample.error) : 'No interfaces found'}</p>
      )}
    </section>
  )
}
