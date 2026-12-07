"use client"

import { cn } from "@leadstudio/ui/cn"
import createGlobe, { type Globe, type Marker } from "cobe"
import { MapPin } from "lucide-react"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { anglesFor, countryName, type GeoPlace } from "@/lib/geo-places"

type Rgb = [number, number, number]

function hexToRgb(hex: string, fallback: Rgb): Rgb {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  return m ? [parseInt(m[1] ?? "0", 16) / 255, parseInt(m[2] ?? "0", 16) / 255, parseInt(m[3] ?? "0", 16) / 255] : fallback
}

function subscribeTheme(onChange: () => void) {
  const mo = new MutationObserver(onChange)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => mo.disconnect()
}
const isDark = () => document.documentElement.classList.contains("dark")

const noop = () => () => {}
let webgl: boolean | null = null
function webglSupported(): boolean {
  if (webgl === null) {
    try {
      webgl = Boolean(document.createElement("canvas").getContext("webgl"))
    } catch {
      webgl = false
    }
  }
  return webgl
}

const REDUCE = "(prefers-reduced-motion: reduce)"
const LIVE: Rgb = [0.13, 0.77, 0.37]

/**
 * Globo 3D (WebGL) com os locais de acesso do site: um ponto por cidade,
 * maior quanto mais visitantes; verde = gente no site agora. Gira sozinho,
 * dá para arrastar e clicar num local da lista para virar o globo até ele.
 */
export function VisitorGlobe({ places }: { places: GeoPlace[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const globeRef = useRef<Globe | null>(null)
  const first = places[0]
  const start = anglesFor(first?.lat ?? -14, first?.lon ?? -51)
  const view = useRef({ phi: start.phi, theta: Math.max(-0.6, Math.min(0.6, start.theta)), target: null as null | { phi: number; theta: number }, drag: null as null | { x: number; y: number; phi: number; theta: number }, pause: 0 })
  const [selected, setSelected] = useState<string | null>(null)
  const failed = !useSyncExternalStore(noop, webglSupported, () => true)
  const dark = useSyncExternalStore(subscribeTheme, isDark, () => false)

  const max = places.reduce((m, p) => Math.max(m, p.visitors), 1)
  const markers = useMemo<Marker[]>(
    () =>
      places.map((p) => ({
        id: p.key,
        location: [p.lat, p.lon],
        size: (p.key === selected ? 0.03 : 0) + 0.025 + 0.075 * Math.sqrt(p.visitors / max),
        ...(p.live > 0 ? { color: LIVE } : {}),
      })),
    [places, max, selected],
  )
  const markersRef = useRef(markers)

  useEffect(() => {
    markersRef.current = markers
    globeRef.current?.update({ markers })
  }, [markers])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const primary = getComputedStyle(document.documentElement).getPropertyValue("--primary")
    const size = () => Math.max(1, canvas.offsetWidth) * dpr
    let globe: Globe
    try {
      globe = createGlobe(canvas, {
        devicePixelRatio: dpr,
        width: size(),
        height: size(),
        phi: view.current.phi,
        theta: view.current.theta,
        dark: dark ? 1 : 0,
        diffuse: dark ? 1.4 : 1.2,
        mapSamples: 16000,
        mapBrightness: dark ? 5 : 8,
        mapBaseBrightness: dark ? 0.02 : 0,
        baseColor: dark ? [0.22, 0.22, 0.24] : [1, 1, 1],
        markerColor: hexToRgb(primary, dark ? [0.77, 1, 0.24] : [0.31, 0.44, 0]),
        glowColor: dark ? [0.1, 0.1, 0.11] : [0.92, 0.93, 0.9],
        markers: markersRef.current,
        markerElevation: 0.02,
        opacity: dark ? 0.9 : 1,
        context: { preserveDrawingBuffer: true },
      })
    } catch {
      return
    }
    globeRef.current = globe
    const reduce = window.matchMedia(REDUCE).matches
    let frame = 0
    const loop = () => {
      const v = view.current
      if (!v.drag) {
        if (v.target) {
          // Caminho mais curto até o ponto escolhido.
          const dPhi = Math.atan2(Math.sin(v.target.phi - v.phi), Math.cos(v.target.phi - v.phi))
          v.phi += dPhi * 0.08
          v.theta += (v.target.theta - v.theta) * 0.08
          if (Math.abs(dPhi) < 0.002 && Math.abs(v.target.theta - v.theta) < 0.002) v.target = null
        } else if (v.pause > 0) {
          v.pause -= 1
        } else if (!reduce) {
          v.phi += 0.0025
        }
      }
      globe.update({ phi: v.phi, theta: v.theta })
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    const ro = new ResizeObserver(() => globe.update({ width: size(), height: size() }))
    ro.observe(canvas)
    requestAnimationFrame(() => canvas.classList.add("opacity-100"))
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      globe.destroy()
      globeRef.current = null
    }
  }, [dark])

  const focus = (p: GeoPlace) => {
    setSelected(p.key)
    const a = anglesFor(p.lat, p.lon)
    view.current.target = { phi: a.phi, theta: Math.max(-0.9, Math.min(0.9, a.theta)) }
    view.current.pause = 360 // ~6 s parado no local
  }

  const total = places.reduce((s, p) => s + p.visitors, 0)
  const countries = new Set(places.map((p) => p.country).filter(Boolean)).size
  const top = places.slice(0, 8)

  return (
    <div className="grid items-center gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
      <div className="relative mx-auto aspect-square w-full max-w-[26rem]">
        {failed ? (
          <p className="grid size-full place-items-center rounded-full border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            Seu navegador não conseguiu desenhar o globo (WebGL desativado). A lista ao lado mostra os mesmos locais.
          </p>
        ) : (
          <canvas
            ref={canvasRef}
            aria-hidden
            className="size-full cursor-grab touch-none opacity-0 transition-opacity duration-700 [contain:layout_paint_size] active:cursor-grabbing"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              view.current.target = null
              view.current.drag = { x: e.clientX, y: e.clientY, phi: view.current.phi, theta: view.current.theta }
            }}
            onPointerMove={(e) => {
              const d = view.current.drag
              if (!d) return
              view.current.phi = d.phi + (e.clientX - d.x) / 180
              view.current.theta = Math.max(-1.2, Math.min(1.2, d.theta + (e.clientY - d.y) / 260))
            }}
            onPointerUp={() => {
              view.current.drag = null
              view.current.pause = 240
            }}
            onPointerCancel={() => {
              view.current.drag = null
            }}
          />
        )}
      </div>

      <div className="grid content-start gap-3">
        <p className="text-sm text-muted-foreground">
          <strong className="text-foreground tabular-nums">{total.toLocaleString("pt-BR")}</strong> {total === 1 ? "visitante" : "visitantes"} em{" "}
          <strong className="text-foreground tabular-nums">{places.length}</strong> {places.length === 1 ? "local" : "locais"}
          {countries > 1 ? ` de ${String(countries)} países` : countries === 1 && places[0]?.country ? ` · ${countryName(places[0].country)}` : ""}
        </p>
        <ul className="grid gap-1" aria-label="Locais de acesso">
          {top.map((p) => (
            <li key={p.key}>
              <button
                type="button"
                onClick={() => focus(p)}
                aria-pressed={selected === p.key}
                className={cn(
                  "relative grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 overflow-hidden rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-surface-2",
                  selected === p.key && "bg-surface-3",
                )}
              >
                <span aria-hidden className="absolute inset-y-0 left-0 bg-primary/10" style={{ width: `${String(Math.round((p.visitors / max) * 100))}%` }} />
                <MapPin aria-hidden className={cn("relative size-3.5 shrink-0", p.live > 0 ? "text-success" : "text-muted-foreground")} />
                <span className="relative truncate" title={p.approximate ? `${p.label} (posição aproximada pelo estado ou país)` : p.label}>
                  {p.label}
                  {p.live > 0 ? <span className="ml-1.5 text-xs text-success">· {p.live} agora</span> : null}
                </span>
                <span className="relative tabular-nums text-muted-foreground">{p.visitors.toLocaleString("pt-BR")}</span>
              </button>
            </li>
          ))}
        </ul>
        {places.length > top.length ? <p className="text-xs text-muted-foreground">+ {places.length - top.length} locais no globo.</p> : null}
        <p className="text-xs text-muted-foreground">
          Localização aproximada (cidade), informada pela rede do visitante. O IP não é guardado. Arraste o globo para girar; clique num local para ir até ele.
        </p>
      </div>
    </div>
  )
}
