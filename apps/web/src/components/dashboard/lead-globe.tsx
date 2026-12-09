"use client"

import { cn } from "@leadstudio/ui/cn"
import createGlobe, { type Globe, type Marker } from "cobe"
import { useEffect, useMemo, useRef, useState } from "react"
import { anglesFor } from "@/lib/geo-places"

export interface GlobePoint {
  lat: number
  lng: number
  count: number
  city: string
  kind: "lead" | "client"
}

type Filter = "all" | "lead" | "client"

const LEAD_COLOR: [number, number, number] = [0.77, 1, 0.24]
const CLIENT_COLOR: [number, number, number] = [0.25, 0.8, 1]
const BRAZIL: [number, number] = [-14, -52]

/** Ângulos do cobe para deixar [lat, lng] de frente para a câmera. */
function focus([lat, lng]: [number, number]): [number, number] {
  const a = anglesFor(lat, lng)
  return [a.phi, Math.max(-0.9, Math.min(0.9, a.theta))]
}

export function LeadGlobe({ points, showClients }: { points: GlobePoint[]; showClients: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const target = useRef<[number, number]>(focus(BRAZIL))
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [filter, setFilter] = useState<Filter>("all")

  const visible = useMemo(() => points.filter((p) => filter === "all" || p.kind === filter), [points, filter])
  const max = useMemo(() => Math.max(1, ...visible.map((p) => p.count)), [visible])
  const cities = useMemo(() => {
    const byCity = new Map<string, { city: string; lead: number; client: number; at: [number, number] }>()
    for (const p of visible) {
      // Alguns leads vêm sem UF: agrupa pelo nome da cidade e mostra a UF quando houver.
      const key = (p.city.split(" · ")[0] ?? p.city).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()
      const c = byCity.get(key) ?? { city: p.city, lead: 0, client: 0, at: [p.lat, p.lng] }
      if (!c.city.includes(" · ") && p.city.includes(" · ")) c.city = p.city
      c[p.kind] += p.count
      byCity.set(key, c)
    }
    return [...byCity.values()].sort((a, b) => b.lead + b.client - (a.lead + a.client)).slice(0, 6)
  }, [visible])
  const totals = useMemo(
    () => ({
      lead: points.filter((p) => p.kind === "lead").reduce((s, p) => s + p.count, 0),
      client: points.filter((p) => p.kind === "client").reduce((s, p) => s + p.count, 0),
    }),
    [points],
  )

  const markers = useMemo<Marker[]>(
    () =>
      visible.map((p) => ({
        location: [p.lat, p.lng],
        size: 0.025 + 0.06 * Math.sqrt(p.count / max),
        color: p.kind === "client" ? CLIENT_COLOR : LEAD_COLOR,
      })),
    [visible, max],
  )
  const markersRef = useRef(markers)
  const globeRef = useRef<Globe | null>(null)
  useEffect(() => {
    markersRef.current = markers
    globeRef.current?.update({ markers })
  }, [markers])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dark = document.documentElement.classList.contains("dark")
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const size = () => Math.max(1, canvas.offsetWidth) * dpr
    let [phi, theta] = target.current
    let globe: Globe
    try {
      globe = createGlobe(canvas, {
        devicePixelRatio: dpr,
        width: size(),
        height: size(),
        phi,
        theta,
        dark: dark ? 1 : 0,
        diffuse: dark ? 1.4 : 1.2,
        mapSamples: 16000,
        mapBrightness: dark ? 5 : 8,
        mapBaseBrightness: dark ? 0.02 : 0,
        baseColor: dark ? [0.22, 0.22, 0.24] : [1, 1, 1],
        markerColor: LEAD_COLOR,
        glowColor: dark ? [0.1, 0.1, 0.11] : [0.92, 0.93, 0.9],
        markers: markersRef.current,
        markerElevation: 0.02,
        opacity: dark ? 0.9 : 1,
      })
    } catch {
      return
    }
    globeRef.current = globe
    let frame = 0
    const loop = () => {
      if (!drag.current) {
        if (!reduce) target.current = [target.current[0] + 0.0012, target.current[1]]
        phi += (target.current[0] - phi) * 0.08
        theta += (target.current[1] - theta) * 0.08
      }
      globe.update({ phi, theta })
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    const ro = new ResizeObserver(() => globe.update({ width: size(), height: size() }))
    ro.observe(canvas)
    const onDown = (e: PointerEvent) => {
      drag.current = { x: e.clientX, y: e.clientY }
      canvas.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent) => {
      if (!drag.current) return
      phi += (e.clientX - drag.current.x) / 180
      theta = Math.max(-1.2, Math.min(1.2, theta + (e.clientY - drag.current.y) / 260))
      drag.current = { x: e.clientX, y: e.clientY }
      target.current = [phi, theta]
    }
    const onUp = () => {
      drag.current = null
    }
    canvas.addEventListener("pointerdown", onDown)
    canvas.addEventListener("pointermove", onMove)
    canvas.addEventListener("pointerup", onUp)
    canvas.addEventListener("pointercancel", onUp)
    requestAnimationFrame(() => canvas.classList.add("opacity-100"))
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      globe.destroy()
      globeRef.current = null
      canvas.removeEventListener("pointerdown", onDown)
      canvas.removeEventListener("pointermove", onMove)
      canvas.removeEventListener("pointerup", onUp)
      canvas.removeEventListener("pointercancel", onUp)
    }
  }, [])

  const filters: { id: Filter; label: string }[] = showClients
    ? [
        { id: "all", label: "Todos" },
        { id: "lead", label: "Leads" },
        { id: "client", label: "Clientes" },
      ]
    : []

  return (
    <div className="grid items-center gap-6 md:grid-cols-[minmax(0,1fr)_260px]">
      <div className="relative mx-auto aspect-square w-full max-w-[460px]">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Globo com ${totals.lead} leads${showClients ? ` e ${totals.client} clientes` : ""} no mapa`}
          className="size-full cursor-grab touch-none opacity-0 transition-opacity duration-700 [contain:layout_paint_size] active:cursor-grabbing"
        />
      </div>
      <div className="grid content-start gap-4 text-sm">
        {filters.length ? (
          <div role="group" aria-label="Mostrar no globo" className="inline-flex w-fit rounded-lg border border-border bg-surface p-0.5">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  "rounded-md px-3 py-1 text-muted-foreground transition-colors hover:text-foreground",
                  filter === f.id && "bg-surface-3 font-medium text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        ) : null}
        <ul className="grid gap-1.5">
          <li className="flex items-center gap-2">
            <span aria-hidden className="size-2.5 rounded-full bg-[rgb(197,255,61)] ring-2 ring-surface" />
            <span className="text-muted-foreground">Leads</span>
            <span className="ml-auto font-medium tabular-nums">{totals.lead.toLocaleString("pt-BR")}</span>
          </li>
          {showClients ? (
            <li className="flex items-center gap-2">
              <span aria-hidden className="size-2.5 rounded-full bg-[rgb(64,204,255)] ring-2 ring-surface" />
              <span className="text-muted-foreground">Clientes com assinatura ativa</span>
              <span className="ml-auto font-medium tabular-nums">{totals.client.toLocaleString("pt-BR")}</span>
            </li>
          ) : null}
        </ul>
        {cities.length ? (
          <div className="grid gap-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Principais cidades</p>
            {cities.map((c) => (
              <button
                key={c.city}
                type="button"
                onClick={() => {
                  const [phi, theta] = focus(c.at)
                  const cur = target.current[0]
                  // Caminho mais curto (o ângulo dá voltas).
                  target.current = [cur + Math.atan2(Math.sin(phi - cur), Math.cos(phi - cur)), theta]
                }}
                className="flex items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-surface-2"
                title="Girar o globo até aqui"
              >
                <span className="truncate">{c.city}</span>
                <span className="ml-auto tabular-nums text-muted-foreground">{(c.lead + c.client).toLocaleString("pt-BR")}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">Nenhum lead com localização ainda. Os leads da prospecção aparecem aqui.</p>
        )}
        <p className="text-xs text-muted-foreground">Arraste para girar.</p>
      </div>
    </div>
  )
}
