"use client"

import type { SiteNode, Theme } from "@leadstudio/site-schema"
import { useEffect, useRef, useState } from "react"
import { SitePreview } from "./site-preview"

const RENDER_WIDTH = 1280

/**
 * Miniatura do topo do site (menu + primeiras seções) no layout de
 * computador, reduzida para caber no card. Só monta quando chega perto da
 * tela, para a grade com muitos protótipos continuar leve.
 */
export function SiteThumb({ theme, header, root }: { theme: Theme; header: SiteNode | null; root: SiteNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState<number | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let ro: ResizeObserver | null = null
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        io.disconnect()
        const update = () => setScale(el.clientWidth / RENDER_WIDTH)
        update()
        ro = new ResizeObserver(update)
        ro.observe(el)
      },
      { rootMargin: "300px" },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      ro?.disconnect()
    }
  }, [])

  return (
    <div
      ref={ref}
      aria-hidden
      className="relative aspect-[16/10] w-full overflow-hidden bg-surface-2"
      style={{ background: theme.colors.background }}
    >
      {scale !== null ? (
        <div inert className="pointer-events-none absolute top-0 left-0 origin-top-left select-none" style={{ width: RENDER_WIDTH, transform: `scale(${String(scale)})` }}>
          <SitePreview theme={theme} header={header} footer={null} root={root} mode={{ interactive: false, reduceMotion: true, disableHeroVideo: true }} />
        </div>
      ) : null}
    </div>
  )
}
