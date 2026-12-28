import { useId, useState } from 'react'

type Point = { at: string; value: number | null }

// A null snapshot marks a break between two measurements. If the clock
// moved backwards, preserve arrival order until the break leaves the chart.
export function timePositions(times: string[]) {
  const ms = times.map((at) => Date.parse(at))
  const first = ms[0]
  const last = ms.at(-1)
  let previous = -Infinity
  const ordered = ms.every((time) => {
    if (!Number.isFinite(time)) return true
    if (time <= previous) return false
    previous = time
    return true
  })
  if (!ordered || first === undefined || last === undefined || !(last > first)) {
    return times.map((_, i) => (times.length > 1 ? (100 * i) / (times.length - 1) : 50))
  }
  return ms.map((time, i) => {
    const at = Number.isFinite(time) ? time : (ms[i - 1]! + ms[i + 1]!) / 2
    return (100 * (at - first)) / (last - first)
  })
}

function utcTime(at: string) {
  return new Date(at).toISOString().slice(11, 23) + ' UTC'
}

export function Chart({
  windowSeconds,
  secondary,
  points,
  name,
  area = false,
  formatTime = utcTime,
}: {
  windowSeconds?: number
  secondary?: (number | null)[]
  points: Point[]
  name: string
  area?: boolean
  formatTime?: (at: string) => string
}) {
  const gradient = useId()
  const [cursor, setActive] = useState<number | null>(null)
  const peak = Math.max(...points.map((p) => p.value ?? 0), ...(secondary ?? []).map((v) => v ?? 0))
  const ceiling =
    windowSeconds && peak > 0
      ? Math.max(20, Math.ceil(peak / 20) * 20)
      : Math.max(25, Math.ceil(peak / 25) * 25)
  const end = points.length - 1
  const active = cursor === null ? null : Math.min(cursor, end)
  const positions = windowSeconds
    ? windowPositions(
        points.map((p) => p.at),
        windowSeconds,
      )
    : timePositions(points.map((point) => point.at))
  const x = (i: number) => positions[i]!
  const y = (value: number) => 102 - (value / ceiling) * 100
  const selected = active === null ? undefined : points[active]
  const label = selected
    ? (selected.at ? formatTime(selected.at) : 'Gap') +
      ' · ' +
      (secondary ? 'P ' : '') +
      (selected.value === null ? 'Unavailable' : selected.value.toFixed(1) + '%') +
      (secondary ? ' · E ' + (secondary[active!]?.toFixed(1) ?? '—') + '%' : '')
    : ''
  const paths: { line: string; first: number }[] = []
  points.forEach(({ value }, i) => {
    if (value === null) return
    const at = x(i)
    const xy = at + ' ' + y(value)
    if (points[i - 1]?.value == null) {
      paths.push({ line: 'M' + xy, first: at })
    } else {
      const segment = paths.at(-1)!
      segment.line += ' L' + xy
    }
  })
  return (
    <div
      className="trend"
      role="slider"
      tabIndex={0}
      aria-label={name + ' history'}
      aria-valuemin={0}
      aria-valuemax={end}
      aria-valuenow={active ?? end}
      aria-valuetext={label || 'Latest point'}
      onFocus={() => setActive(end)}
      onBlur={() => setActive(null)}
      onPointerLeave={(e) => {
        if (document.activeElement !== e.currentTarget) setActive(null)
      }}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        const target = (100 * (e.clientX - box.left)) / box.width
        setActive(
          positions.reduce(
            (best, x, i) => (Math.abs(x - target) < Math.abs(positions[best]! - target) ? i : best),
            0,
          ),
        )
      }}
      onKeyDown={(e) => {
        const positions: Record<string, number> = {
          Home: 0,
          End: end,
          ArrowLeft: (active ?? end) - 1,
          ArrowRight: (active ?? end) + 1,
        }
        if (Object.hasOwn(positions, e.key)) {
          e.preventDefault()
          setActive(Math.max(0, Math.min(end, positions[e.key]!)))
        }
      }}
    >
      {windowSeconds && (
        <>
          {[0, 1, 2, 3, 4].map((i) => (
            <span className="axis-y" key={i} style={{ bottom: ((2 + 25 * i) / 104) * 100 + '%' }}>
              {(ceiling * i) / 4}%
            </span>
          ))}
          {Array.from({ length: 7 }, (_, i) => (
            <span className="axis-x" key={i} style={{ left: (i / 6) * 100 + '%' }}>
              {i === 6 ? 'Now' : (windowSeconds * (6 - i)) / 6 + 's'}
            </span>
          ))}
        </>
      )}
      <svg aria-hidden viewBox="0 0 100 104" preserveAspectRatio="none">
        {area && (
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity="0.42" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0.05" />
            </linearGradient>
          </defs>
        )}
        {area &&
          paths.map(({ line, first }) => (
            <path
              key={'fill-' + first}
              fill={'url(#' + gradient + ')'}
              d={line + ' V104 H' + first + ' Z'}
            />
          ))}
        {paths.map(({ line, first }) => (
          <path
            key={first}
            d={line}
            fill="none"
            stroke="currentColor"
            vectorEffect="non-scaling-stroke"
            strokeWidth={area ? 2 : 1.8}
            strokeLinejoin="round"
          />
        ))}
        {secondary && <Trace values={secondary} positions={positions} ceiling={ceiling} />}
      </svg>
      <span className="scale">Scale 0–{ceiling}%</span>
      {points.map(({ value }, i) =>
        value !== null &&
        (i === end ||
          i === active ||
          (points[i - 1]?.value == null && points[i + 1]?.value == null)) ? (
          <i key={i} style={{ left: x(i) + '%', top: (y(value) / 104) * 100 + '%' }} />
        ) : null,
      )}
      {selected && (
        <>
          <b style={{ left: x(active!) + '%' }} />
          <output>{label}</output>
        </>
      )}
    </div>
  )
}

export function windowPositions(times: string[], seconds: number) {
  const end = Date.parse(times.at(-1)!)
  return times.map((at, i) => {
    const time = at ? Date.parse(at) : (Date.parse(times[i - 1]!) + Date.parse(times[i + 1]!)) / 2
    return 100 * (1 - (end - time) / (seconds * 1000))
  })
}

export function Trace({
  values,
  positions,
  ceiling,
}: {
  values: (number | null)[]
  positions: number[]
  ceiling: number
}) {
  return (
    <path
      fill="none"
      stroke="var(--green)"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
      vectorEffect="non-scaling-stroke"
      d={values
        .map((v, i) =>
          v == null
            ? ''
            : (values[i - 1] == null ? 'M' : 'L') +
              positions[i] +
              ' ' +
              (102 - (v * 100) / ceiling) +
              ' l0 0',
        )
        .join(' ')}
    />
  )
}
