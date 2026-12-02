"use client"

import * as React from "react"

/**
 * Gráficos próprios em SVG/HTML (ver docs/stages/ETAPA-3.md):
 * série única, uma cor validada (token --chart-1), marcas finas, grade recessiva,
 * tooltip por marca (hover e foco) e tabela equivalente para leitores de tela.
 */

const dayFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" })
const fullDayFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "UTC" })

function niceMax(value: number): number {
  if (value <= 4) return 4
  const pow = 10 ** Math.floor(Math.log10(value))
  for (const step of [1, 2, 2.5, 5, 10]) {
    const candidate = Math.ceil(value / (step * pow)) * step * pow
    if (candidate >= value) return candidate
  }
  return value
}

export function DailyColumns({ data, label }: { data: { day: string; value: number }[]; label: string }) {
  const [active, setActive] = React.useState<number | null>(null)
  const width = 640
  const height = 180
  const pad = { top: 12, right: 8, bottom: 24, left: 32 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)))
  const slot = innerW / Math.max(1, data.length)
  const barW = Math.max(2, Math.min(24, slot - 2))
  const ticks = [0, max / 2, max]
  const y = (v: number) => pad.top + innerH - (v / max) * innerH
  const labelIdx = new Set([0, Math.floor((data.length - 1) / 2), data.length - 1])
  const total = data.reduce((s, d) => s + d.value, 0)
  const current = active !== null ? data[active] : undefined

  return (
    <figure className="grid gap-2">
      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full overflow-visible" role="img" aria-label={`${label}: ${total} no período`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
                {Number.isInteger(t) ? t.toLocaleString("pt-BR") : ""}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.left + i * slot + (slot - barW) / 2
            const h = d.value > 0 ? Math.max(2, (d.value / max) * innerH) : 0
            const r = Math.min(4, barW / 2, h)
            const top = pad.top + innerH - h
            const path =
              h > 0
                ? `M${x},${pad.top + innerH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${pad.top + innerH} Z`
                : ""
            return (
              <g key={d.day}>
                {path ? <path d={path} fill="var(--chart-1)" opacity={active === null || active === i ? 1 : 0.45} /> : null}
                <rect
                  x={pad.left + i * slot}
                  y={pad.top}
                  width={slot}
                  height={innerH}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`${fullDayFormat.format(new Date(d.day))}: ${d.value}`}
                  className="outline-none focus-visible:stroke-ring focus-visible:stroke-2"
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                />
                {labelIdx.has(i) ? (
                  <text
                    x={pad.left + i * slot + slot / 2}
                    y={height - 6}
                    textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"}
                    className="fill-muted-foreground text-[10px]"
                  >
                    {dayFormat.format(new Date(d.day))}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
        {current && active !== null ? (
          <div
            role="status"
            className="pointer-events-none absolute top-0 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs shadow-md"
            style={{
              left: `${((pad.left + active * slot + slot / 2) / width) * 100}%`,
              transform: `translateX(${active > data.length / 2 ? "-100%" : "0"})`,
            }}
          >
            <p className="font-semibold tabular-nums">{current.value.toLocaleString("pt-BR")}</p>
            <p className="text-muted-foreground">{dayFormat.format(new Date(current.day))}</p>
          </div>
        ) : null}
      </div>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none hover:text-foreground">Ver dados em tabela</summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr>
              <th className="py-1 font-medium">Dia</th>
              <th className="py-1 text-right font-medium">{label}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {data.map((d) => (
              <tr key={d.day} className="border-t border-border">
                <td className="py-1">{dayFormat.format(new Date(d.day))}</td>
                <td className="py-1 text-right">{d.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/** Barras horizontais com nome e valor sempre visíveis (sem dependência de cor). */
export function BarList({
  items,
  label,
  emptyText,
}: {
  items: { key: string; name: string; value: number; hint?: string | undefined }[]
  label: string
  emptyText: string
}) {
  const max = Math.max(1, ...items.map((i) => i.value))
  if (items.length === 0 || items.every((i) => i.value === 0)) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>
  }
  return (
    <ul className="grid gap-2.5" aria-label={label}>
      {items.map((item) => (
        <li key={item.key} className="grid gap-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{item.name}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {item.value.toLocaleString("pt-BR")}
              {item.hint ? <span className="ml-1 text-xs">({item.hint})</span> : null}
            </span>
          </div>
          <div className="h-2 rounded-full bg-chart-grid" aria-hidden>
            <div
              className="h-2 rounded-full bg-chart-1"
              style={{ width: item.value > 0 ? `max(${(item.value / max) * 100}%, 4px)` : 0 }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
