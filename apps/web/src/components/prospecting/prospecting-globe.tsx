"use client"

import { cn } from "@leadstudio/ui/cn"
import createGlobe, { type Globe, type Marker } from "cobe"
import * as React from "react"

export type GlobePhase = "idle" | "searching" | "results" | "empty"

export interface GlobePoint {
  latitude: number
  longitude: number
  score: number
}

const RAD = Math.PI / 180
/** Centro do Brasil, onde o globo descansa antes da primeira busca. */
const BRAZIL: [number, number] = [-14.2, -51.9]
/** Aproximação na região buscada (o globo passa da borda, como um zoom). */
const RESULTS_ZOOM = 1.9

/** Ângulos do globo (cobe) que deixam a coordenada de frente para quem olha. */
function facing([lat, lon]: [number, number]): { phi: number; theta: number } {
  return { phi: Math.PI - (lon * RAD - Math.PI / 2), theta: lat * RAD }
}

/** Diferença angular pelo caminho mais curto (para não dar a volta no globo). */
function shortest(from: number, to: number): number {
  const d = (to - from) % (2 * Math.PI)
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d
}

const SCORE_COLORS: Record<"high" | "mid" | "low", [number, number, number]> = {
  high: [0.25, 0.85, 0.55],
  mid: [1, 0.74, 0.25],
  low: [0.65, 0.7, 0.82],
}
const tier = (score: number) => (score >= 70 ? "high" : score >= 40 ? "mid" : "low")

function usePrefersReducedMotion(): boolean {
  const [reduce, setReduce] = React.useState(false)
  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setReduce(mq.matches)
    sync()
    mq.addEventListener("change", sync)
    return () => mq.removeEventListener("change", sync)
  }, [])
  return reduce
}

/**
 * Globo 3D (WebGL) que representa a prospecção: gira devagar em repouso,
 * acelera durante a busca e vira até a região buscada, com um ponto por
 * empresa encontrada (cor pelo score). Dá para girar arrastando.
 */
export function ProspectingGlobe({
  phase,
  focus,
  points,
  title,
  description,
  compact,
}: {
  phase: GlobePhase
  /** Centro da área buscada (null antes da primeira busca). */
  focus: [number, number] | null
  points: GlobePoint[]
  title: string
  description: string
  compact: boolean
}) {
  const wrapRef = React.useRef<HTMLDivElement>(null)
  /** O cobe embrulha o canvas num elemento próprio; por isso o canvas é criado fora do React. */
  const hostRef = React.useRef<HTMLDivElement>(null)
  const reduce = usePrefersReducedMotion()
  const [size, setSize] = React.useState(0)
  const [ready, setReady] = React.useState(false)
  // Estado da animação fora do React (muda a cada quadro).
  const anim = React.useRef({ phi: facing(BRAZIL).phi, theta: 0.3, scale: 1, dragX: 0, dragY: 0, dragging: false, lastX: 0, lastY: 0 })
  const live = React.useRef({ phase, focus, reduce })

  const markers = React.useMemo<Marker[]>(() => {
    const list: Marker[] = points.slice(0, 300).map((p) => ({ location: [p.latitude, p.longitude], size: 0.022, color: SCORE_COLORS[tier(p.score)] }))
    if (focus && phase === "results" && list.length === 0) list.push({ location: focus, size: 0.05, color: [0.55, 0.6, 1] })
    return list
  }, [points, focus, phase])
  const markersRef = React.useRef(markers)
  // O loop de animação lê sempre o estado mais recente.
  React.useEffect(() => {
    live.current = { phase, focus, reduce }
    markersRef.current = markers
  })

  // Tamanho do globo acompanha o espaço disponível.
  React.useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect
      if (box) setSize(Math.round(Math.min(box.width, box.height)))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => {
    const host = hostRef.current
    if (!host || size < 40) return
    const canvas = document.createElement("canvas")
    canvas.setAttribute("aria-hidden", "true")
    canvas.style.width = `${size}px`
    canvas.style.height = `${size}px`
    host.append(canvas)
    let globe: Globe
    try {
      globe = createGlobe(canvas, {
        devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        width: size,
        height: size,
        phi: anim.current.phi,
        theta: anim.current.theta,
        dark: 1,
        diffuse: 1.2,
        scale: anim.current.scale,
        mapSamples: 16000,
        mapBrightness: 5,
        baseColor: [0.22, 0.25, 0.34],
        markerColor: SCORE_COLORS.low,
        glowColor: [0.32, 0.36, 0.75],
        markers: markersRef.current,
        markerElevation: 0.01,
      })
    } catch {
      host.replaceChildren()
      return
    }
    const readyFrame = requestAnimationFrame(() => setReady(true))
    let shownMarkers = markersRef.current

    let frame = 0
    let visible = true
    const io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting)
    })
    io.observe(host)

    const tick = () => {
      frame = requestAnimationFrame(tick)
      if (!visible || document.hidden) return
      const a = anim.current
      const { phase: ph, focus: fc, reduce: rm } = live.current
      if (!a.dragging) {
        // A rotação de quem arrastou volta aos poucos ao movimento automático.
        a.dragX *= 0.94
        a.dragY *= 0.9
      }
      if (ph === "results" && fc) {
        const target = facing(fc)
        const k = rm ? 1 : 0.06
        a.phi += shortest(a.phi, target.phi) * k
        a.theta += (target.theta - a.theta) * k
        a.scale += (RESULTS_ZOOM - a.scale) * (rm ? 1 : 0.04)
      } else {
        const speed = rm ? 0 : ph === "searching" ? 0.022 : 0.0035
        a.phi += speed
        a.theta += ((ph === "searching" ? 0.15 : 0.3) - a.theta) * 0.04
        a.scale += (1 - a.scale) * 0.05
      }
      const next = markersRef.current !== shownMarkers ? (shownMarkers = markersRef.current) : undefined
      globe.update({ phi: a.phi + a.dragX, theta: Math.max(-1.2, Math.min(1.2, a.theta + a.dragY)), scale: a.scale, ...(next ? { markers: next } : {}) })
    }
    tick()
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(readyFrame)
      io.disconnect()
      globe.destroy()
      host.replaceChildren()
    }
  }, [size])

  const onPointerDown = (e: React.PointerEvent) => {
    const a = anim.current
    a.dragging = true
    a.lastX = e.clientX
    a.lastY = e.clientY
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const a = anim.current
    if (!a.dragging) return
    a.dragX += (e.clientX - a.lastX) / 180
    a.dragY += (e.clientY - a.lastY) / 260
    a.lastX = e.clientX
    a.lastY = e.clientY
  }
  const onPointerUp = () => {
    anim.current.dragging = false
  }

  const counts = { high: 0, mid: 0, low: 0 }
  for (const p of points) counts[tier(p.score)]++

  return (
    <div
      className={cn(
        "relative isolate grid overflow-hidden rounded-lg border border-white/10 text-white transition-[min-height] duration-500",
        compact ? "min-h-64 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" : "min-h-96 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:flex-1",
      )}
      style={{ background: "radial-gradient(120% 90% at 75% 50%, #1a1f3a 0%, #0c0e18 55%, #07080d 100%)" }}
    >
      <div className="relative z-10 flex flex-col justify-center gap-3 p-6 sm:p-8">
        <p className="flex items-center gap-2 text-xs font-medium tracking-[0.18em] text-white/60 uppercase">
          <span
            aria-hidden
            className={cn("size-2 rounded-full", phase === "searching" ? "animate-pulse bg-amber-300" : phase === "results" ? "bg-emerald-400" : "bg-indigo-300")}
          />
          {phase === "searching" ? "Prospectando" : phase === "results" ? "Busca concluída" : "Prospecção"}
        </p>
        <h2 id="results-title" className="text-xl font-semibold text-balance sm:text-2xl" aria-live="polite">
          {title}
        </h2>
        <p className="max-w-md text-sm text-white/70">{description}</p>
        {phase === "results" && points.length > 0 ? (
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/75" aria-label="Legenda dos pontos no globo">
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full bg-emerald-400" /> Score alto ({counts.high})
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full bg-amber-300" /> Médio ({counts.mid})
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full bg-slate-300" /> Baixo ({counts.low})
            </li>
          </ul>
        ) : null}
      </div>
      <div ref={wrapRef} className={cn("relative grid place-items-center", compact ? "h-64 sm:h-auto" : "h-80 sm:h-auto")}>
        {phase === "searching" && !reduce ? (
          <span
            aria-hidden
            className="pointer-events-none absolute aspect-square animate-spin rounded-full opacity-60 [animation-duration:2.4s]"
            style={{ width: size * 0.92, background: "conic-gradient(from 0deg, transparent 0deg, rgb(129 140 248 / 0.35) 50deg, transparent 90deg)" }}
          />
        ) : null}
        <div
          ref={hostRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={cn("cursor-grab touch-none transition-opacity duration-700 active:cursor-grabbing", ready ? "opacity-100" : "opacity-0")}
          // Na aproximação o globo passa da borda do canvas: a máscara arredonda e esfuma o recorte.
          style={{ width: size, height: size, maskImage: "radial-gradient(circle closest-side, #000 82%, transparent 100%)", WebkitMaskImage: "radial-gradient(circle closest-side, #000 82%, transparent 100%)" }}
        />
      </div>
    </div>
  )
}
