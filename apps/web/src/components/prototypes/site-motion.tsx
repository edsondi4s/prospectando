"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { signalHeroVideoReady } from "./site-loader"

/**
 * Revelação ao rolar: ativa as animações declaradas nos nós (`data-anim`) do
 * site que contém este marcador. Sem JavaScript, ou para quem prefere menos
 * movimento, o conteúdo aparece direto (o CSS só esconde com `.site-motion`).
 */
export function SiteMotion() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const root = ref.current?.parentElement
    if (!root || typeof IntersectionObserver === "undefined") return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    // A primeira leitura vem do próprio IntersectionObserver (assíncrona, sem
    // forçar layout): o que já está na tela ao abrir aparece direto (sem piscar
    // nem atrasar o LCP); só depois disso o CSS esconde o que está abaixo da dobra.
    let armed = false
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting || (!armed && e.boundingClientRect.top < window.innerHeight)) {
            e.target.classList.add("is-visible")
            io.unobserve(e.target)
          }
        }
        if (!armed) {
          armed = true
          root.classList.add("site-motion")
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    )
    const watch = (scope: ParentNode) => scope.querySelectorAll("[data-anim]:not(.is-visible)").forEach((el) => io.observe(el))
    watch(root)
    // Nós inseridos depois (editor) também animam.
    const mo = new MutationObserver(() => watch(root))
    mo.observe(root, { childList: true, subtree: true })
    return () => {
      io.disconnect()
      mo.disconnect()
      root.classList.remove("site-motion")
    }
  }, [])
  return <span ref={ref} hidden />
}

/**
 * Vídeo de fundo do hero: sem som, em loop, sem controles. Não carrega para
 * quem prefere menos movimento ou economia de dados (fica a foto).
 */
const REDUCE = "(prefers-reduced-motion: reduce)"

function subscribeMotion(onChange: () => void) {
  const mq = window.matchMedia(REDUCE)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}

function videoAllowed(): boolean {
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  return !window.matchMedia(REDUCE).matches && !saveData
}

export function BackdropVideo({ src, poster }: { src: string; poster: string }) {
  // No servidor nunca renderiza (fica a foto); no navegador respeita a preferência.
  const enabled = useSyncExternalStore(subscribeMotion, videoAllowed, () => false)
  if (!enabled) return null
  return (
    <video
      className="site-backdrop-video absolute inset-0 size-full object-cover"
      autoPlay
      muted
      loop
      playsInline
      preload="metadata"
      poster={poster}
      onPlaying={signalHeroVideoReady}
      aria-hidden
      tabIndex={-1}
    >
      <source src={src} type="video/mp4" />
    </video>
  )
}

/**
 * Filtro SVG da refração do liquid glass. Só o Chromium aplica filtro SVG em
 * `backdrop-filter`; nos outros fica o vidro com desfoque e reflexo (CSS).
 */
export function GlassFilter() {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const root = ref.current?.parentElement
    if (!root || !("userAgentData" in navigator)) return
    root.setAttribute("data-glass-refract", "")
    return () => root.removeAttribute("data-glass-refract")
  }, [])
  return (
    <svg ref={ref} aria-hidden width="0" height="0" style={{ position: "absolute", pointerEvents: "none" }}>
      <filter id="site-liquid-glass" x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.006 0.011" numOctaves={2} seed={7} result="noise" />
        <feGaussianBlur in="noise" stdDeviation={2.5} result="soft" />
        <feDisplacementMap in="SourceGraphic" in2="soft" scale={34} xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  )
}

const YOUTUBE_ORIGIN = "https://www.youtube-nocookie.com"

/**
 * Vídeo do YouTube como fundo (player sem cookies, sem som e sem controles).
 * Cobre a seção como `object-cover`: a área é um container de tamanho e o
 * iframe 16:9 cresce até sobrar nas duas direções, e ainda é ampliado para
 * esconder o título e a marca do player nas bordas (mais ainda com `crop`,
 * para vídeos de cinema com faixas pretas). Só aparece quando o player avisa
 * que está tocando (API de mensagens do iframe), então a tela de carregamento
 * e o título inicial nunca ficam por cima da foto.
 */
export function BackdropYouTube({ src, crop = false }: { src: string; crop?: boolean }) {
  const enabled = useSyncExternalStore(subscribeMotion, videoAllowed, () => false)
  const ref = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const frame = ref.current
    let done = false
    let heard = false
    const timers: number[] = []
    const show = (delay: number) => {
      if (done) return
      done = true
      timers.push(window.setTimeout(() => {
        setReady(true)
        signalHeroVideoReady()
      }, delay))
    }
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== YOUTUBE_ORIGIN || e.source !== frame?.contentWindow || typeof e.data !== "string") return
      let data: { event?: string; info?: unknown }
      try {
        data = JSON.parse(e.data) as typeof data
      } catch {
        return
      }
      heard = true
      const info = data.info
      const state = typeof info === "number" ? info : typeof info === "object" && info ? (info as { playerState?: unknown }).playerState : undefined
      // 1 = tocando: espera o título inicial do player sumir antes do fade.
      // No celular o player mostra pausa/avançar por ~3 s ao começar: espera sumir.
      if ((data.event === "onStateChange" || data.event === "infoDelivery") && state === 1) show(3200)
    }
    window.addEventListener("message", onMessage)
    // Pede ao player para enviar os eventos (repetido até ele responder).
    const listen = window.setInterval(() => {
      if (heard) return window.clearInterval(listen)
      frame?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), YOUTUBE_ORIGIN)
    }, 300)
    // Sem resposta (bloqueador, rede lenta): mostra mesmo assim depois de um tempo.
    timers.push(window.setTimeout(() => show(0), 9000))
    return () => {
      window.removeEventListener("message", onMessage)
      window.clearInterval(listen)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [enabled, src])

  if (!enabled) return null
  const url = `${src}&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`
  return (
    <div aria-hidden className="site-backdrop-video pointer-events-none absolute inset-0 overflow-hidden" style={{ containerType: "size" }}>
      <iframe
        ref={ref}
        src={url}
        title="Vídeo de fundo"
        tabIndex={-1}
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        loading="eager"
        className="absolute top-1/2 left-1/2 border-0 transition-opacity duration-1000"
        style={{
          width: "max(100cqw, 177.78cqh)",
          height: "max(100cqh, 56.25cqw)",
          transform: `translate(-50%, -50%) scale(${crop ? "1.42" : "1.2"})`,
          opacity: ready ? 1 : 0,
        }}
      />
    </div>
  )
}

/**
 * Links internos do site publicado (#sobre, #contato…): rolagem suave até a
 * seção (respeitando quem prefere menos movimento e o espaço do cabeçalho
 * fixo), fecha o menu do celular e leva o foco do teclado para a seção.
 */
export function SiteAnchors() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const root = ref.current?.parentElement
    if (!root) return
    const closeMenus = (except?: Element | null) =>
      root.querySelectorAll("details.site-menu[open]").forEach((d) => {
        if (d !== except) d.removeAttribute("open")
      })
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const el = e.target instanceof Element ? e.target : null
      closeMenus(el?.closest("details.site-menu"))
      const link = el?.closest<HTMLAnchorElement>("a[href^='#']")
      if (!link) return
      const hash = link.getAttribute("href") ?? ""
      let id = ""
      try {
        id = decodeURIComponent(hash.slice(1))
      } catch {
        return
      }
      const target = id ? document.getElementById(id) : null
      if (!target && id !== "inicio" && id !== "") return
      e.preventDefault()
      closeMenus()
      const behavior: ScrollBehavior = window.matchMedia(REDUCE).matches ? "auto" : "smooth"
      if (target) target.scrollIntoView({ behavior, block: "start" })
      else window.scrollTo({ top: 0, behavior })
      if (window.location.hash !== hash) window.history.pushState(null, "", hash)
      if (target) {
        if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1")
        target.focus({ preventScroll: true })
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenus()
    }
    root.addEventListener("click", onClick)
    document.addEventListener("keydown", onKey)
    return () => {
      root.removeEventListener("click", onClick)
      document.removeEventListener("keydown", onKey)
    }
  }, [])
  return <span ref={ref} hidden />
}

/**
 * Cabeçalho sobre a abertura com foto: mede a altura do cabeçalho (para a
 * foto começar no topo da página, por trás dele) e marca `data-top` enquanto
 * a página está no topo, quando o cabeçalho fica transparente. Ao rolar, ele
 * volta à cor de fundo com desfoque.
 */
export function SiteHeaderOverlay() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const root = ref.current?.parentElement
    const header = root?.querySelector<HTMLElement>(":scope > header[data-overlay]")
    if (!root || !header) return
    // A altura vem do ResizeObserver (chamado logo na primeira pintura), sem
    // ler o layout de forma síncrona na montagem.
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect.height ?? 0
      root.style.setProperty("--site-header-h", `${Math.round(height)}px`)
    })
    // O HTML já chega com `data-top` (página no topo); a rolagem atualiza. Sem
    // leitura na montagem: ler scrollY com o layout pendente força um reflow.
    const onScroll = () => header.toggleAttribute("data-top", window.scrollY < 24)
    observer.observe(header)
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", onScroll)
    }
  }, [])
  return <span ref={ref} hidden />
}
