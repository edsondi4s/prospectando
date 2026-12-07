"use client"

import { ArrowLeft, ArrowRight, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import type * as React from "react"

/**
 * Galeria ampliável: clicar (ou Enter) numa foto da seção abre a foto grande
 * numa janela (<dialog>), com setas, teclado (← →, Esc) e contador. Usa a
 * maior versão da foto que já está na página (srcset), sem buscar nada novo.
 */
interface Shot { src: string; alt: string }

function largest(img: HTMLImageElement): string {
  const candidates = img.srcset.split(",").map((c) => c.trim().split(/\s+/)[0]).filter((c): c is string => Boolean(c))
  return candidates.at(-1) ?? img.currentSrc ?? img.src
}

export function SiteLightbox({ children }: { children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [shots, setShots] = useState<Shot[]>([])
  const [index, setIndex] = useState(0)

  const images = () => [...(root.current?.querySelectorAll<HTMLImageElement>("figure img") ?? [])].filter((img) => !img.closest("[aria-hidden]"))

  // Fotos focáveis pelo teclado.
  useEffect(() => {
    for (const img of images()) {
      const figure = img.closest("figure")
      if (figure && !figure.hasAttribute("tabindex")) {
        figure.tabIndex = 0
        figure.setAttribute("role", "button")
        figure.setAttribute("aria-label", `Ampliar foto: ${img.alt}`)
      }
    }
  })

  const open = (target: EventTarget | null) => {
    const figure = (target as HTMLElement | null)?.closest("figure")
    const img = figure?.querySelector("img")
    if (!img || figure?.closest("[aria-hidden]")) return
    const list = images()
    const i = list.indexOf(img)
    if (i < 0) return
    setShots(list.map((el) => ({ src: largest(el), alt: el.alt })))
    setIndex(i)
    dialog.current?.showModal()
  }

  const go = useCallback((dir: -1 | 1) => setIndex((i) => (shots.length ? (i + dir + shots.length) % shots.length : 0)), [shots.length])
  const shot = shots[index]

  return (
    <div
      ref={root}
      className="site-lightbox contents"
      onClick={(e) => open(e.target)}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && (e.target as HTMLElement).tagName === "FIGURE") {
          e.preventDefault()
          open(e.target)
        }
      }}
    >
      {children}
      <dialog
        ref={dialog}
        aria-label="Foto ampliada"
        className="site-lightbox-dialog m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 text-white backdrop:bg-black/90"
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(-1)
          if (e.key === "ArrowRight") go(1)
        }}
      >
        <div className="grid h-full grid-rows-[auto_1fr_auto] gap-3 p-4" onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}>
          <div className="flex items-center justify-between text-sm text-white/80">
            <span>{shots.length ? `${String(index + 1)} / ${String(shots.length)}` : null}</span>
            <button type="button" onClick={() => dialog.current?.close()} className="grid size-11 cursor-pointer place-items-center rounded-full bg-white/10 transition hover:bg-white/20">
              <X aria-hidden className="size-5" />
              <span className="sr-only">Fechar</span>
            </button>
          </div>
          <div className="relative grid min-h-0 place-items-center" onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}>
            {/* eslint-disable-next-line @next/next/no-img-element -- mesma foto já carregada na página, em tamanho maior */}
            {shot ? <img src={shot.src} alt={shot.alt} className="max-h-[calc(100dvh-9rem)] max-w-full rounded-lg object-contain shadow-2xl" /> : null}
            {shots.length > 1 ? (
              <>
                <button type="button" onClick={() => go(-1)} className="absolute left-0 grid size-12 cursor-pointer place-items-center rounded-full bg-black/40 transition hover:bg-black/60">
                  <ArrowLeft aria-hidden className="size-5" />
                  <span className="sr-only">Foto anterior</span>
                </button>
                <button type="button" onClick={() => go(1)} className="absolute right-0 grid size-12 cursor-pointer place-items-center rounded-full bg-black/40 transition hover:bg-black/60">
                  <ArrowRight aria-hidden className="size-5" />
                  <span className="sr-only">Próxima foto</span>
                </button>
              </>
            ) : null}
          </div>
          <p className="text-center text-sm text-white/80">{shot?.alt}</p>
        </div>
      </dialog>
    </div>
  )
}
