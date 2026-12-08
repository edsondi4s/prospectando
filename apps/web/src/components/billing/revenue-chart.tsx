"use client"

import * as React from "react"
import { formatCents } from "@/lib/billing/format"

/**
 * Recebido por mês: série única em colunas (token --chart-1), grade recessiva,
 * tooltip por coluna (hover e foco) e tabela equivalente.
 */

const compact = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 })

function niceMax(value: number): number {
  if (value <= 0) return 100_00
  const pow = 10 ** Math.floor(Math.log10(value))
  for (const step of [1, 2, 2.5, 5, 10]) {
    const candidate = Math.ceil(value / (step * pow)) * step * pow
    if (candidate >= value) return candidate
  }
  return value
}

export function RevenueChart({ data }: { data: { month: string; label: string; cents: number }[] }) {
  const [active, setActive] = React.useState<number | null>(null)
  const width = 640
  const height = 200
  const pad = { top: 12, right: 8, bottom: 24, left: 52 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const max = niceMax(Math.max(0, ...data.map((d) => d.cents)))
  const slot = innerW / Math.max(1, data.length)
  const barW = Math.max(4, Math.min(28, slot - 8))
  const ticks = [0, max / 2, max]
  const y = (v: number) => pad.top + innerH - (v / max) * innerH
  const total = data.reduce((s, d) => s + d.cents, 0)
  const current = active !== null ? data[active] : undefined

  return (
    <figure className="grid gap-2">
      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full overflow-visible" role="group" aria-label={`Recebido por mês: ${formatCents(total)} no período`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
                {compact.format(t / 100)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.left + i * slot + (slot - barW) / 2
            const h = d.cents > 0 ? Math.max(2, (d.cents / max) * innerH) : 0
            const r = Math.min(4, barW / 2, h)
            const top = pad.top + innerH - h
            const path =
              h > 0
                ? `M${x},${pad.top + innerH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${pad.top + innerH} Z`
                : ""
            return (
              <g key={d.month}>
                {path ? <path d={path} fill="var(--chart-1)" opacity={active === null || active === i ? 1 : 0.45} /> : null}
                <rect
                  x={pad.left + i * slot}
                  y={pad.top}
                  width={slot}
                  height={innerH}
                  fill="transparent"
                  tabIndex={0}
                  role="img"
                  aria-label={`${d.label}: ${formatCents(d.cents)}`}
                  className="outline-none focus-visible:stroke-ring focus-visible:stroke-2"
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                />
                {i % 2 === data.length % 2 || i === data.length - 1 ? (
                  <text x={pad.left + i * slot + slot / 2} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                    {d.label}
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
            <p className="font-semibold tabular-nums">{formatCents(current.cents)}</p>
            <p className="text-muted-foreground">{current.label}</p>
          </div>
        ) : null}
      </div>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none hover:text-foreground">Ver dados em tabela</summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr>
              <th className="py-1 font-medium">Mês</th>
              <th className="py-1 text-right font-medium">Recebido</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {data.map((d) => (
              <tr key={d.month} className="border-t border-border">
                <td className="py-1">{d.label}</td>
                <td className="py-1 text-right">{formatCents(d.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
