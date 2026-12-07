"use client"

import { useEffect, useRef, useState } from "react"
import type { Loader, SvgLogo, SvgShape } from "@leadstudio/site-schema"

/**
 * Tela de carregamento do site publicado. Vem no HTML do servidor (aparece no
 * primeiro quadro, antes do JavaScript) e sai quando a página terminou de
 * carregar e, se a abertura tem vídeo, quando o vídeo já está tocando sem a
 * interface do player. Tempo máximo de 8 s; sem JavaScript, o CSS a esconde
 * sozinho depois de 10 s (globals.css).
 */

/** Sinal do vídeo da abertura (site-motion): atributo na raiz e evento. */
export const VIDEO_READY_EVENT = "site:video-ready"
export function signalHeroVideoReady() {
  document.documentElement.dataset.siteVideo = "ready"
  window.dispatchEvent(new Event(VIDEO_READY_EVENT))
}

const MAX_MS = 8000
const EXIT_MS = 900

export interface LoaderBrand {
  name: string
  /** Logotipo do cabeçalho (imagem enviada), usado quando não há SVG. */
  image?: { src: string; width: number; height: number } | undefined
}

function videoWillPlay(): boolean {
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches && !saveData
}

export function SiteLoader({ loader, brand, waitVideo }: { loader: Loader; brand: LoaderBrand; waitVideo: boolean }) {
  const [state, setState] = useState<"on" | "out" | "gone">("on")
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const timers: number[] = []
    let raf = 0
    let finished = false
    // Mínimo para a animação do logotipo ser vista (desenhar leva mais tempo).
    const minMs = loader.logoAnimation === "draw" ? 1900 : 1100
    const needVideo = waitVideo && videoWillPlay()
    let loaded = document.readyState === "complete"
    let video = !needVideo || document.documentElement.dataset.siteVideo === "ready"

    const finish = () => {
      if (finished) return
      finished = true
      cancelAnimationFrame(raf)
      setProgress(100)
      timers.push(window.setTimeout(() => setState("out"), 260))
      timers.push(window.setTimeout(() => setState("gone"), 260 + EXIT_MS))
    }
    const check = () => {
      if (loaded && video) timers.push(window.setTimeout(finish, Math.max(0, minMs - performance.now())))
    }
    const onLoad = () => {
      loaded = true
      check()
    }
    const onVideo = () => {
      video = true
      check()
    }
    // Progresso aproximado (vai até 90% e completa ao terminar).
    const tick = () => {
      const t = performance.now()
      setProgress((p) => Math.max(p, Math.min(90, Math.round(90 * (1 - Math.exp(-t / 1600))))))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    window.addEventListener("load", onLoad)
    window.addEventListener(VIDEO_READY_EVENT, onVideo)
    timers.push(window.setTimeout(finish, Math.max(0, MAX_MS - performance.now())))
    check()
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("load", onLoad)
      window.removeEventListener(VIDEO_READY_EVENT, onVideo)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [loader.logoAnimation, waitVideo])

  if (state === "gone") return null
  return <LoaderScreen loader={loader} brand={brand} state={state} progress={progress} />
}

const BACKGROUND: Record<Loader["background"], { background: string; color: string }> = {
  background: { background: "var(--site-background)", color: "var(--site-text)" },
  primary: { background: "var(--site-primary)", color: "var(--site-onPrimary)" },
  text: { background: "var(--site-text)", color: "var(--site-background)" },
}

/** A tela em si (também usada na prévia do editor, com `contained`). */
export function LoaderScreen({ loader, brand, state, progress, contained = false }: {
  loader: Loader
  brand: LoaderBrand
  state: "on" | "out"
  progress: number
  contained?: boolean
}) {
  const colors = BACKGROUND[loader.background]
  const accent = loader.background === "background" ? "var(--site-primary)" : "currentColor"
  return (
    <div
      className="site-loader"
      data-state={state}
      data-exit={loader.exit}
      data-contained={contained || undefined}
      role={contained ? undefined : "status"}
      aria-live={contained ? undefined : "polite"}
      style={{ "--loader-bg": colors.background, color: colors.color, "--loader-accent": accent } as React.CSSProperties}
    >
      {contained ? null : <span className="sr-only">{state === "on" ? "Carregando o site" : "Site carregado"}</span>}
      <div aria-hidden className="site-loader-content">
        <LoaderLogo loader={loader} brand={brand} />
        <Indicator kind={loader.indicator} progress={progress} />
      </div>
    </div>
  )
}

function LoaderLogo({ loader, brand }: { loader: Loader; brand: LoaderBrand }) {
  const anim = loader.logoAnimation
  if (loader.logo) return <SvgLogoView logo={loader.logo} animation={anim} />
  // Sem SVG não dá para desenhar o contorno: desenhar e sequência viram "surgir".
  const simple = anim === "pulse" ? "pulse" : "fade"
  if (brand.image) {
    const h = 72
    const w = Math.min(260, Math.round((brand.image.width * h) / brand.image.height))
    // eslint-disable-next-line @next/next/no-img-element -- logotipo enviado (Storage do Supabase)
    return <img src={brand.image.src} alt="" width={w} height={h} className="site-loader-logo" data-logo-anim={simple} style={{ height: h, width: "auto", maxWidth: 260 }} />
  }
  const initial = brand.name.trim().charAt(0).toUpperCase() || "•"
  return (
    <span className="site-loader-logo flex flex-col items-center gap-3" data-logo-anim={simple}>
      <span className="grid size-16 place-items-center rounded-full text-2xl font-bold" style={{ background: "var(--loader-accent)", color: "var(--loader-bg)", fontFamily: "var(--site-font-heading)" }}>
        {initial}
      </span>
      <span className="text-lg font-semibold tracking-tight" style={{ fontFamily: "var(--site-font-heading)" }}>{brand.name}</span>
    </span>
  )
}

/** Logotipo SVG recriado a partir das formas validadas (nunca SVG bruto). */
export function SvgLogoView({ logo, animation, className }: { logo: SvgLogo; animation?: Loader["logoAnimation"]; className?: string }) {
  const [x, y, w, h] = logo.viewBox
  const outline = Math.max(w, h) / 160
  const delayStep = Math.min(90, 1100 / Math.max(1, logo.shapes.length))
  return (
    <svg viewBox={`${String(x)} ${String(y)} ${String(w)} ${String(h)}`} className={className ?? "site-loader-logo site-loader-svg"} data-logo-anim={animation} role="img" aria-hidden>
      {logo.shapes.map((s, i) => (
        <Shape key={i} shape={s} index={i} delay={Math.round(i * delayStep)} draw={animation === "draw"} outline={outline} />
      ))}
    </svg>
  )
}

function Shape({ shape, index, delay, draw, outline }: { shape: SvgShape; index: number; delay: number; draw: boolean; outline: number }) {
  const fill = shape.fill ?? "currentColor"
  const hasStroke = shape.stroke !== undefined && shape.stroke !== "none"
  const props = {
    fill,
    // Ao desenhar, formas só com preenchimento ganham contorno na própria cor (some no fim).
    stroke: hasStroke ? shape.stroke : draw ? (fill === "none" ? "currentColor" : fill) : undefined,
    strokeWidth: hasStroke ? shape.strokeWidth : draw ? outline : undefined,
    strokeLinecap: shape.strokeLinecap,
    strokeLinejoin: shape.strokeLinejoin,
    opacity: shape.opacity,
    fillRule: shape.fillRule,
    transform: shape.transform,
    pathLength: 1,
    "data-outline": !hasStroke && draw ? "" : undefined,
    style: { "--d": `${String(delay)}ms`, "--i": index } as React.CSSProperties,
  }
  switch (shape.t) {
    case "path":
      return <path d={shape.d} {...props} />
    case "circle":
      return <circle cx={shape.cx} cy={shape.cy} r={shape.r} {...props} />
    case "ellipse":
      return <ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} {...props} />
    case "rect":
      return <rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.rx} ry={shape.ry} {...props} />
    case "line":
      return <line x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} {...props} />
    case "polygon":
      return <polygon points={shape.points} {...props} />
    case "polyline":
      return <polyline points={shape.points} {...props} />
  }
}

function Indicator({ kind, progress }: { kind: Loader["indicator"]; progress: number }) {
  switch (kind) {
    case "spinner":
      return <span className="site-loader-spinner" />
    case "dots":
      return (
        <span className="site-loader-dots">
          <i />
          <i />
          <i />
        </span>
      )
    case "bar":
      return (
        <span className="site-loader-bar">
          <i style={{ transform: `scaleX(${String(progress / 100)})` }} />
        </span>
      )
    case "counter":
      return <span className="site-loader-counter">{progress}%</span>
    case "none":
      return null
  }
}

/** Prévia no editor: repete a entrada e a saída a cada clique (ou mudança). */
export function LoaderPreview({ loader, brand }: { loader: Loader; brand: LoaderBrand }) {
  const [run, setRun] = useState(0)
  return (
    <div className="grid gap-2">
      <div className="relative h-56 overflow-hidden rounded-md border border-border" style={{ background: "repeating-linear-gradient(45deg, var(--site-surface), var(--site-surface) 12px, var(--site-background) 12px, var(--site-background) 24px)" }}>
        <PreviewRun key={`${String(run)}-${JSON.stringify(loader)}`} loader={loader} brand={brand} />
      </div>
      <button type="button" className="w-fit text-xs font-medium text-primary underline-offset-2 hover:underline" onClick={() => setRun((r) => r + 1)}>
        Ver a animação de novo
      </button>
    </div>
  )
}

function PreviewRun({ loader, brand }: { loader: Loader; brand: LoaderBrand }) {
  const [state, setState] = useState<"on" | "out">("on")
  const [progress, setProgress] = useState(0)
  const start = useRef(0)
  useEffect(() => {
    start.current = performance.now()
    const id = window.setInterval(() => setProgress(Math.min(100, Math.round(((performance.now() - start.current) / 2400) * 100))), 50)
    const out = window.setTimeout(() => setState("out"), 2700)
    return () => {
      window.clearInterval(id)
      window.clearTimeout(out)
    }
  }, [])
  return <LoaderScreen loader={loader} brand={brand} state={state} progress={progress} contained />
}
