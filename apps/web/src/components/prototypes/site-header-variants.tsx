import { cn } from "@leadstudio/ui/cn"
import { Menu, X } from "lucide-react"
import type * as React from "react"

/**
 * Disposições extras do cabeçalho dos sites gerados:
 * - floating: menu em pílula flutuante, afastado das bordas;
 * - split: links divididos dos dois lados, nome/logotipo no centro;
 * - minimal: só o nome e o botão "Menu", que abre um painel em tela cheia.
 * As peças (marca, links, botão, menu recolhido) vêm prontas do SiteHeader.
 */
export type ExtraHeaderVariant = "floating" | "split" | "minimal" | "pills"

export function isExtraHeaderVariant(v: string): v is ExtraHeaderVariant {
  return v === "floating" || v === "split" || v === "minimal" || v === "pills"
}

export function ExtraHeader({
  variant,
  shell,
  shellStyle,
  brand,
  centeredBrand,
  links,
  cta,
  menu,
  panelLinks,
  panelCta,
  interactive,
}: {
  variant: ExtraHeaderVariant
  shell: string
  shellStyle: React.CSSProperties
  brand: React.ReactNode
  centeredBrand: React.ReactNode
  links: React.ReactNode[]
  cta: React.ReactNode
  menu: React.ReactNode
  /** Links e botão no estilo do painel em tela cheia (modelo minimal). */
  panelLinks: React.ReactNode[]
  panelCta: React.ReactNode
  interactive: boolean
}) {
  if (variant === "floating") {
    const { background, ...rest } = shellStyle
    return (
      <div className="px-3 pt-3 @3xl:px-6 @3xl:pt-4">
        <div
          className={cn(shell, "mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 rounded-full border px-4 shadow-[0_12px_40px_-16px_rgb(0_0_0/0.35)] @3xl:h-16 @3xl:px-6")}
          style={{ ...rest, background: background ? `color-mix(in srgb, ${String(background)} 78%, transparent)` : undefined, borderColor: "color-mix(in srgb, currentColor 14%, transparent)" }}
        >
          {brand}
          <span className="flex items-center gap-6 text-sm font-medium">
            <nav aria-label="Principal" className="hidden items-center gap-6 @3xl:flex">{links}</nav>
            {cta}
            {menu}
          </span>
        </div>
      </div>
    )
  }
  if (variant === "pills") {
    // Cada link é uma pílula de vidro; o primeiro fica preenchido, e o botão à direita em pílula clara.
    return (
      <div className={shell} style={{ ...shellStyle, background: "transparent", backdropFilter: "none", boxShadow: "none" }}>
        <div className="mx-auto grid h-16 w-full max-w-6xl grid-cols-[1fr_auto] items-center gap-4 @3xl:h-20 @3xl:grid-cols-[1fr_auto_1fr]">
          {brand}
          <nav aria-label="Principal" className="site-pill-nav hidden items-center gap-1.5 text-sm font-medium @3xl:flex">{links}</nav>
          <span className="site-pill-cta flex items-center justify-end gap-3 text-sm font-medium">
            {cta}
            {menu}
          </span>
        </div>
      </div>
    )
  }
  if (variant === "split") {
    const half = Math.ceil(links.length / 2)
    return (
      <div className={shell} style={shellStyle}>
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 @3xl:hidden">
          {brand}
          <span className="flex items-center gap-4 text-sm font-medium">{menu}</span>
        </div>
        <div className="mx-auto hidden h-20 w-full max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-6 text-sm font-medium @3xl:grid">
          <nav aria-label="Principal" className="flex items-center gap-7">{links.slice(0, half)}</nav>
          {centeredBrand}
          <span className="flex items-center justify-end gap-7">
            <nav aria-label="Mais links" className="flex items-center gap-7">{links.slice(half)}</nav>
            {cta}
          </span>
        </div>
      </div>
    )
  }
  return (
    <div className={shell} style={{ ...shellStyle, backdropFilter: "none" }}>
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 @3xl:h-20">
        {brand}
        <span className="flex items-center gap-5 text-sm font-medium">
          {cta}
          {panelLinks.length > 0 ? (
            <details className="site-menu group/menu">
              <summary
                className="relative z-[61] flex h-10 cursor-pointer list-none items-center gap-2 px-4 text-xs font-semibold tracking-[0.16em] uppercase transition-colors group-open/menu:text-[var(--site-background)] [&::-webkit-details-marker]:hidden"
                style={{ borderRadius: "var(--site-btn-radius)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 30%, transparent)" }}
              >
                <Menu aria-hidden className="size-4 group-open/menu:hidden" />
                <X aria-hidden className="hidden size-4 group-open/menu:block" />
                <span className="group-open/menu:hidden">Menu</span>
                <span className="hidden group-open/menu:inline">Fechar</span>
              </summary>
              <div
                className={cn("site-menu-full z-[60] flex flex-col justify-center gap-2 px-8 py-24 @3xl:px-20", interactive ? "fixed inset-0" : "absolute inset-x-0 top-0 min-h-[440px]")}
                style={{ background: "var(--site-text)", color: "var(--site-background)" }}
              >
                <nav aria-label="Principal" className="site-menu-full-nav grid gap-1 text-4xl font-semibold tracking-tight @3xl:text-6xl" style={{ fontFamily: "var(--site-font-heading)" }}>
                  {panelLinks}
                </nav>
                {panelCta ? <div className="site-menu-full-cta mt-8" style={{ "--i": panelLinks.length } as React.CSSProperties}>{panelCta}</div> : null}
              </div>
            </details>
          ) : null}
        </span>
      </div>
    </div>
  )
}
