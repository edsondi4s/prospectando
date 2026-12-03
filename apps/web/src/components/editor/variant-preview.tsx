"use client"

import type { SiteNode, Theme } from "@leadstudio/site-schema"
import { useEffect, useRef, useState } from "react"
import { SitePreview } from "@/components/prototypes/site-preview"

const RENDER_WIDTH = 1200

/**
 * Miniatura real de uma seção: renderiza a seção com o tema do site em
 * 1200 px de largura (layout de computador) e reduz para caber no card,
 * com altura até `height`.
 */
export function SectionThumb({ theme, node, height = 150 }: { theme: Theme; node: SiteNode; height?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ scale: 0.2, contentHeight: height / 0.2 })
  useEffect(() => {
    const el = ref.current
    const content = inner.current
    if (!el || !content) return
    const update = () => setSize({ scale: el.clientWidth / RENDER_WIDTH, contentHeight: content.offsetHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    ro.observe(content)
    return () => ro.disconnect()
  }, [])
  const scale = size.scale
  // Seções curtas não deixam sobra vazia; as longas são cortadas na altura máxima.
  const visible = Math.min(height, Math.max(48, Math.round(size.contentHeight * scale)))
  const root = { id: "thumb-root", type: "page", props: {}, children: [node] } as SiteNode
  return (
    <div ref={ref} className="relative w-full overflow-hidden rounded-md bg-surface-2" style={{ height: visible }} aria-hidden>
      <div ref={inner} inert className="pointer-events-none absolute top-0 left-0 origin-top-left select-none" style={{ width: RENDER_WIDTH, transform: `scale(${String(scale)})` }}>
        <SitePreview theme={theme} header={null} footer={null} root={root} mode={{ interactive: false, reduceMotion: true, disableHeroVideo: true }} />
      </div>
    </div>
  )
}
