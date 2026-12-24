import { useState } from 'react'

type Point = { at: string; value: number | null }

function utcTime(at: string) {
  return new Date(at).toISOString().slice(11, 23) + ' UTC'
}

export function Chart({ points, name, formatTime = utcTime }: {
  points: Point[]
  name: string
  formatTime?: (at: string) => string
}) {
  const [active, setActive] = useState<number | null>(null)
  const ceiling = Math.max(25, Math.ceil(Math.max(...points.map((p) => p.value ?? 0)) / 25) * 25)
  const end = points.length - 1
  const x = (i: number) => (end ? (100 * i) / end : 50)
  const y = (value: number) => 102 - (value / ceiling) * 100
  const selected = active === null ? undefined : points[active]
  const label = selected
    ? (selected.at ? formatTime(selected.at) : 'Gap') +
      ' · ' +
      (selected.value === null ? 'Unavailable' : selected.value.toFixed(1) + '%')
    : ''
  const paths: string[] = []
  let path = ''
  points.forEach(({ value }, i) => {
    if (value === null) {
      if (path) paths.push(path)
      path = ''
    } else path += (path ? ' L' : 'M') + x(i) + ' ' + y(value)
  })
  if (path) paths.push(path)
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
        setActive(
          Math.max(0, Math.min(end, Math.round(((e.clientX - box.left) * end) / box.width))),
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
      <svg aria-hidden viewBox="0 0 100 104" preserveAspectRatio="none">
        {paths.map((d) => (
          <path
            key={d}
            d={d}
            fill="none"
            stroke="currentColor"
            vectorEffect="non-scaling-stroke"
            strokeWidth="1.8"
          />
        ))}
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
