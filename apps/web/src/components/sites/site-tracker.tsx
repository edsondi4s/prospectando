"use client"

import { usePathname } from "next/navigation"
import * as React from "react"
import { SITE_COLLECT_PATH } from "@/lib/site-host"

type Conversion = "whatsapp" | "phone" | "email" | "form" | "cta" | "map"
type SiteEvent = Record<string, string | number>

/** Conversão pelo destino do link (WhatsApp, telefone, e-mail, mapa). */
export function conversionOf(href: string): Conversion | null {
  const h = href.trim().toLowerCase()
  if (h.startsWith("tel:")) return "phone"
  if (h.startsWith("mailto:")) return "email"
  if (h.startsWith("whatsapp:") || /^https?:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|chat\.whatsapp\.com)\//.test(h)) return "whatsapp"
  if (/^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.|waze\.com|ul\.waze\.com)/.test(h)) return "map"
  return null
}

const CTA = /contato|contact|or[cç]amento|agend|reserv|compr|pedid|pe[cç]a|fale|quero|matr[ií]cul|cadastr|inscrev/i

/** Botão de chamada para ação (contato, orçamento, agendamento) que não é WhatsApp/telefone. */
function isCta(link: Element): boolean {
  return CTA.test(link.getAttribute("href") ?? "") || CTA.test((link as HTMLElement).innerText ?? "")
}

/** Rótulo curto do elemento clicado (texto visível ou aria-label), sem dados digitados. */
function labelOf(el: Element): string {
  const text = el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || el.tagName.toLowerCase()
  return text.replace(/\s+/g, " ").trim().slice(0, 80)
}

/** Origem da visita: referer externo e UTM (ou o clique de anúncio do Google/Meta). */
function attribution(): SiteEvent {
  const out: SiteEvent = {}
  const q = new URLSearchParams(window.location.search)
  const utm = (k: string) => q.get(k)?.slice(0, 100)
  const source = utm("utm_source") ?? (q.has("gclid") || q.has("gbraid") || q.has("wbraid") ? "google" : q.has("fbclid") ? "facebook" : undefined)
  const medium = utm("utm_medium") ?? (q.has("gclid") || q.has("gbraid") || q.has("wbraid") ? "cpc" : undefined)
  const campaign = utm("utm_campaign")
  if (source) out.us = source
  if (medium) out.um = medium
  if (campaign) out.uc = campaign
  try {
    const ref = document.referrer ? new URL(document.referrer).hostname : ""
    if (ref && ref !== window.location.hostname) out.r = ref
  } catch {
    // Referer inválido: visita direta.
  }
  return out
}

/**
 * Métricas próprias do site publicado: visitas, tempo, rolagem, cliques (mapa
 * de calor) e conversões. Sem cookies nem armazenamento no navegador; não
 * envia o que o visitante digita. Desligado dentro de iframes (prévias).
 *
 * Só conta pessoas: nada é enviado até a primeira interação real (mexer o
 * mouse, tocar, rolar com a roda ou o dedo, usar o teclado). Robôs que abrem
 * o site num navegador automático (como os que vigiam certificados SSL novos)
 * não interagem e ficam de fora; navegadores controlados por automação
 * (navigator.webdriver) nunca contam.
 */
export function SiteTracker({ siteId, endpoint = SITE_COLLECT_PATH }: { siteId: string; endpoint?: string }) {
  const pathname = usePathname()
  const queue = React.useRef<SiteEvent[]>([])
  const page = React.useRef({ path: "", visibleMs: 0, visibleSince: 0, maxScroll: 0, sent: false })
  const human = React.useRef(false)

  const flush = React.useCallback(
    (useBeacon: boolean) => {
      if (!human.current || queue.current.length === 0) return
      const batch = queue.current.splice(0, 25)
      const body = JSON.stringify({ s: siteId, e: batch })
      if (useBeacon && navigator.sendBeacon?.(endpoint, new Blob([body], { type: "application/json" }))) return
      void fetch(endpoint, { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {})
    },
    [siteId, endpoint],
  )

  const push = React.useCallback(
    (event: SiteEvent) => {
      // Antes da primeira interação os eventos esperam (com limite).
      if (!human.current && queue.current.length >= 50) return
      queue.current.push(event)
      if (queue.current.length >= 20) flush(false)
    },
    [flush],
  )

  /** Fecha a página atual: tempo visível e rolagem máxima. */
  const closePage = React.useCallback(() => {
    const p = page.current
    if (!p.path || p.sent) return
    if (p.visibleSince) p.visibleMs += performance.now() - p.visibleSince
    p.visibleSince = 0
    p.sent = true
    push({ k: "engagement", p: p.path, d: Math.round(Math.min(p.visibleMs, 86_400_000)), s: Math.round(p.maxScroll) })
  }, [push])

  // Visita a cada mudança de página.
  React.useEffect(() => {
    if (window.top !== window.self) return
    closePage()
    const path = window.location.pathname
    page.current = { path, visibleMs: 0, visibleSince: document.visibilityState === "visible" ? performance.now() : 0, maxScroll: 0, sent: false }
    // Depois da primeira pintura: não disputa com o carregamento nem força layout.
    let timer = 0
    const frame = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        push({ k: "pageview", p: path, vw: window.innerWidth, ...attribution() })
        flush(false)
      }, 0)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [pathname, closePage, push, flush])

  // Primeira interação real: libera o envio do que estava esperando.
  React.useEffect(() => {
    if (window.top !== window.self || navigator.webdriver) return
    const kinds = ["pointermove", "pointerdown", "touchstart", "wheel", "keydown"] as const
    const onInteract = (e: Event) => {
      if (!e.isTrusted || human.current) return
      human.current = true
      for (const k of kinds) window.removeEventListener(k, onInteract, { capture: true })
      flush(false)
    }
    for (const k of kinds) window.addEventListener(k, onInteract, { capture: true, passive: true })
    return () => {
      for (const k of kinds) window.removeEventListener(k, onInteract, { capture: true })
    }
  }, [flush])

  React.useEffect(() => {
    if (window.top !== window.self) return
    // Rolagem medida no máximo uma vez por quadro (sem forçar layout a cada evento).
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        const doc = document.documentElement
        const max = doc.scrollHeight - window.innerHeight
        const pct = max <= 0 ? 100 : (window.scrollY / max) * 100
        if (pct > page.current.maxScroll) page.current.maxScroll = Math.min(100, pct)
      })
    }
    const onVisibility = (e: Event) => {
      const p = page.current
      if (e.type === "pagehide" || document.visibilityState === "hidden") {
        // Ao sair (ou trocar de aba) envia o tempo acumulado desta página.
        closePage()
        flush(true)
      }
      if (document.visibilityState === "visible" && p.sent) {
        // Voltou para a aba: novo trecho de tempo na mesma página.
        page.current = { ...p, visibleMs: 0, visibleSince: performance.now(), sent: false }
      }
    }
    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (!target) return
      const doc = document.documentElement
      const el = target.closest("a,button,[role=button],input[type=submit],summary,label") ?? target
      push({
        k: "click",
        p: window.location.pathname,
        x: Math.round(Math.min(1, Math.max(0, e.clientX / Math.max(1, window.innerWidth))) * 10_000) / 10_000,
        y: Math.round(Math.max(0, e.pageY)),
        h: Math.round(doc.scrollHeight),
        t: labelOf(el),
      })
      const link = target.closest("a[href]")
      const conversion = link ? conversionOf(link.getAttribute("href") ?? "") : null
      if (conversion) push({ k: "conversion", p: window.location.pathname, c: conversion, t: labelOf(link!) })
      else if (link && isCta(link)) push({ k: "conversion", p: window.location.pathname, c: "cta", t: labelOf(link) })
      // Links que saem do site: envia antes da navegação.
      if (link || conversion) flush(true)
    }
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target instanceof HTMLFormElement ? e.target : null
      push({ k: "conversion", p: window.location.pathname, c: "form", t: form ? labelOf(form.querySelector("button[type=submit],button,input[type=submit]") ?? form) : "form" })
      flush(true)
    }
    const timer = window.setInterval(() => flush(false), 10_000)
    window.addEventListener("scroll", onScroll, { passive: true })
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", onVisibility)
    document.addEventListener("click", onClick, { capture: true })
    document.addEventListener("submit", onSubmit, { capture: true })
    return () => {
      window.clearInterval(timer)
      window.cancelAnimationFrame(frame)
      window.removeEventListener("scroll", onScroll)
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", onVisibility)
      document.removeEventListener("click", onClick, { capture: true })
      document.removeEventListener("submit", onSubmit, { capture: true })
    }
  }, [push, flush, closePage])

  return null
}
