"use client"

import type { SiteNode, Theme } from "@leadstudio/site-schema"
import * as React from "react"
import { SitePreview } from "@/components/prototypes/site-preview"

const WIDTH = { mobile: 390, tablet: 820, desktop: 1280 } as const
export type HeatmapDevice = keyof typeof WIDTH

/**
 * Rampa sequencial de um só tom (laranja), do claro ao escuro: mais cliques =
 * mais escuro e mais opaco. Sem arco-íris.
 */
function heatColor(t: number): [number, number, number, number] {
  const light: [number, number, number] = [253, 186, 116]
  const dark: [number, number, number] = [194, 65, 12]
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t)
  return [mix(light[0], dark[0]), mix(light[1], dark[1]), mix(light[2], dark[2]), Math.round(235 * Math.min(1, t ** 0.6))]
}

function drawHeat(canvas: HTMLCanvasElement, points: [number, number][], pageHeight: number, width: number, height: number) {
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (points.length === 0 || pageHeight <= 0) return
  // 1) intensidade acumulada (canal alfa), 2) colorida pela rampa.
  const radius = Math.max(14, width / 28) * ratio
  const alpha = Math.max(0.06, Math.min(0.35, 12 / points.length))
  for (const [x, y] of points) {
    const cx = x * canvas.width
    const cy = Math.min(1, y / pageHeight) * canvas.height
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
    g.addColorStop(0, `rgba(0,0,0,${alpha})`)
    g.addColorStop(1, "rgba(0,0,0,0)")
    ctx.fillStyle = g
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
  }
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = img.data
  let max = 0
  for (let i = 3; i < d.length; i += 4) if ((d[i] ?? 0) > max) max = d[i] ?? 0
  if (max === 0) return
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] ?? 0
    if (a === 0) continue
    const [r, g, b, o] = heatColor(a / max)
    d[i] = r
    d[i + 1] = g
    d[i + 2] = b
    d[i + 3] = o
  }
  ctx.putImageData(img, 0, 0)
}

/**
 * Mapa de calor dos cliques: a página publicada desenhada na largura do
 * aparelho e, por cima, onde os visitantes clicaram. A altura de cada clique é
 * proporcional à altura da página no aparelho de quem clicou.
 */
export function Heatmap({
  site,
  content,
  device,
  points,
  pageHeight,
  scrollReach,
}: {
  /** Página publicada desenhada por baixo dos cliques. */
  site: { theme: Theme; header: SiteNode | null; footer: SiteNode | null; root: SiteNode } | null
  /** Ou um conteúdo pronto (landing do LeadStudio). */
  content?: React.ReactNode
  device: HeatmapDevice
  points: [number, number][]
  pageHeight: number
  scrollReach: { depth: number; share: number }[]
}) {
  const frame = React.useRef<HTMLDivElement>(null)
  const page = React.useRef<HTMLDivElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [scale, setScale] = React.useState(0.5)
  const [height, setHeight] = React.useState(0)
  const width = WIDTH[device]

  React.useEffect(() => {
    const f = frame.current
    const p = page.current
    if (!f || !p) return
    const obs = new ResizeObserver(() => {
      setScale(Math.min(1, f.clientWidth / width))
      setHeight(p.scrollHeight)
    })
    obs.observe(f)
    obs.observe(p)
    return () => obs.disconnect()
  }, [width])

  React.useEffect(() => {
    if (canvas.current && height > 0) drawHeat(canvas.current, points, pageHeight, width, height)
  }, [points, pageHeight, width, height])

  const folds = scrollReach.filter((r) => r.depth > 0 && r.depth < 100 && r.depth % 25 === 0)

  return (
    <div ref={frame} className="relative w-full overflow-hidden rounded-lg border border-border bg-surface-2" style={{ height: height ? height * scale : 400 }}>
      <div className="absolute top-0 left-1/2 origin-top" style={{ width, transform: `translateX(-50%) scale(${scale})` }}>
        <div ref={page} aria-hidden inert className="pointer-events-none select-none">
          {content ??
            (site ? (
              <SitePreview
                theme={site.theme}
                header={site.header}
                footer={site.footer}
                root={site.root}
                mode={{ interactive: false, reduceMotion: true, disableHeroVideo: true }}
              />
            ) : null)}
        </div>
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" style={{ height }} aria-hidden />
        {height > 0
          ? folds.map((r) => (
              <div key={r.depth} className="absolute inset-x-0 border-t-2 border-dashed border-foreground/60" style={{ top: (r.depth / 100) * height }}>
                <span className="absolute right-2 -translate-y-full rounded-t bg-foreground px-2 py-1 text-background" style={{ fontSize: 12 / scale }}>
                  {r.share}% chegam até aqui
                </span>
              </div>
            ))
          : null}
      </div>
    </div>
  )
}
