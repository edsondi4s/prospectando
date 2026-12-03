"use client"

import { useEffect, useRef, useSyncExternalStore } from "react"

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
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-visible")
            io.unobserve(e.target)
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    )
    // O que já está na tela ao abrir aparece direto (sem piscar nem atrasar o LCP);
    // só o conteúdo abaixo da dobra anima ao rolar.
    const fold = window.innerHeight
    root.querySelectorAll("[data-anim]").forEach((el) => {
      if (el.getBoundingClientRect().top < fold) el.classList.add("is-visible")
    })
    const watch = (scope: ParentNode) => scope.querySelectorAll("[data-anim]:not(.is-visible)").forEach((el) => io.observe(el))
    watch(root)
    root.classList.add("site-motion")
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
      aria-hidden
      tabIndex={-1}
    >
      <source src={src} type="video/mp4" />
    </video>
  )
}
