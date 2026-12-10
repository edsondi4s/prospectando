"use client"

import { cn } from "@leadstudio/ui/cn"
import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react"
import { useEffect, useRef, useState } from "react"

export interface HeroSlideImage {
  src: string
  srcSet?: string | undefined
  avgColor?: string | undefined
}

/** Tempo de cada foto na tela. */
const INTERVAL_MS = 6000

const BUTTON =
  "grid size-10 cursor-pointer place-items-center rounded-full bg-black/25 text-white backdrop-blur-sm transition hover:bg-black/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"

/**
 * Fotos de fundo da abertura em carrossel: trocam sozinhas com transição
 * suave, com setas, indicadores e botão de pausa (WCAG 2.2.2). Para ao passar
 * o mouse ou focar os controles, com a aba oculta e com "reduzir movimento".
 * Fora do site interativo (editor, miniaturas) mostra só a primeira foto.
 */
export function HeroSlider({ images, autoplay }: { images: HeroSlideImage[]; autoplay: boolean }) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [hover, setHover] = useState(false)
  const [reduce, setReduce] = useState(false)
  const controls = useRef<HTMLDivElement>(null)
  const count = images.length

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setReduce(query.matches)
    sync()
    query.addEventListener("change", sync)
    return () => query.removeEventListener("change", sync)
  }, [])

  const running = autoplay && count > 1 && !paused && !hover && !reduce
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % count)
    }, INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [running, count])

  const go = (next: number) => setIndex(((next % count) + count) % count)

  return (
    <>
      <div aria-hidden className="absolute inset-0 -z-20 overflow-hidden" style={{ background: images[0]?.avgColor ?? "var(--site-primary)" }}>
        {images.map((img, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- fundo decorativo servido pela CDN do banco de imagens
          <img
            key={img.src}
            src={img.src}
            srcSet={img.srcSet}
            sizes="100vw"
            alt=""
            loading={i === 0 ? "eager" : "lazy"}
            decoding="async"
            className={cn(
              "absolute inset-0 size-full object-cover transition-opacity duration-[1200ms] ease-out motion-reduce:transition-none",
              i === index ? "opacity-100" : "opacity-0",
              // Zoom lento só na foto da vez (reinicia a cada troca).
              i === index && "site-hero-media",
            )}
          />
        ))}
      </div>
      {count > 1 ? (
        <div
          ref={controls}
          role="group"
          aria-roledescription="carrossel"
          aria-label="Fotos da abertura"
          className="absolute inset-x-0 bottom-5 z-10 flex items-center justify-center gap-3 @3xl:bottom-8"
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onFocus={() => setHover(true)}
          onBlur={(e) => {
            if (!controls.current?.contains(e.relatedTarget as Node | null)) setHover(false)
          }}
        >
          <button type="button" className={BUTTON} aria-label="Foto anterior" onClick={() => go(index - 1)}>
            <ArrowLeft aria-hidden className="size-4" />
          </button>
          <div className="flex items-center gap-2">
            {images.map((img, i) => (
              <button
                key={img.src}
                type="button"
                aria-label={`Ir para a foto ${String(i + 1)} de ${String(count)}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => go(i)}
                className="grid h-6 cursor-pointer place-items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <span className={cn("block h-1.5 rounded-full bg-white transition-all duration-300", i === index ? "w-7 opacity-100" : "w-1.5 opacity-55")} />
              </button>
            ))}
          </div>
          <button type="button" className={BUTTON} aria-label="Próxima foto" onClick={() => go(index + 1)}>
            <ArrowRight aria-hidden className="size-4" />
          </button>
          {autoplay && !reduce ? (
            <button
              type="button"
              className={BUTTON}
              aria-label={paused ? "Retomar troca automática das fotos" : "Pausar troca automática das fotos"}
              aria-pressed={paused}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
