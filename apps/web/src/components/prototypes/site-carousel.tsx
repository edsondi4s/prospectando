"use client"

import { cn } from "@leadstudio/ui/cn"
import { ArrowLeft, ArrowRight } from "lucide-react"
import { useRef } from "react"
import type * as React from "react"

/**
 * Carrossel dos sites gerados: rolagem lateral nativa com encaixe (funciona
 * com toque, trackpad e teclado, e sem JavaScript) e setas que avançam uma
 * "página". Respeita "prefers-reduced-motion" na rolagem das setas.
 */
export function SiteCarousel({ items, slide = "card", label }: { items: React.ReactNode[]; slide?: "card" | "wide"; label: string }) {
  const track = useRef<HTMLDivElement>(null)
  const go = (dir: -1 | 1) => {
    const el = track.current
    if (!el) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reduce ? "auto" : "smooth" })
  }
  const button = "site-carousel-btn grid size-11 cursor-pointer place-items-center rounded-full transition hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)]"
  return (
    <div role="region" aria-roledescription="carrossel" aria-label={label} className="site-carousel grid gap-8">
      <div
        ref={track}
        tabIndex={0}
        className="-mx-5 -my-10 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-5 px-5 py-10 [scrollbar-width:none] @md:-mx-8 @md:scroll-px-8 @md:px-8 [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item, i) => (
          <div
            key={i}
            role="group"
            aria-roledescription="item"
            aria-label={`${String(i + 1)} de ${String(items.length)}`}
            className={cn("flex shrink-0 snap-start [&>*]:w-full", slide === "wide" ? "w-[88%] @3xl:w-[70%]" : "w-[84%] @md:w-[46%] @3xl:w-[31.5%]")}
          >
            {item}
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => go(-1)} className={button} style={{ boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 25%, transparent)" }}>
          <ArrowLeft aria-hidden className="size-4" />
          <span className="sr-only">Anterior</span>
        </button>
        <button type="button" onClick={() => go(1)} className={button} style={{ boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 25%, transparent)" }}>
          <ArrowRight aria-hidden className="size-4" />
          <span className="sr-only">Próximo</span>
        </button>
      </div>
    </div>
  )
}
