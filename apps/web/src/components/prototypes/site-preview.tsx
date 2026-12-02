import { FONT_CATALOG, type Palette, type SiteNode, type Style, type Theme } from "@leadstudio/site-schema"
import { cn } from "@leadstudio/ui/cn"
import { ImageIcon } from "lucide-react"
import type * as React from "react"

/**
 * Pré-visualização ESTRUTURAL do SiteDocument (somente leitura). Renderiza o
 * catálogo fechado de componentes com os tokens do tema; todo texto é
 * escapado pelo React e links não navegam. O renderer de publicação e o
 * editor visual chegam nas Etapas 5 e 6.
 */

const PAD_X: Record<string, string> = { "0": "px-0", "1": "px-1", "2": "px-2", "3": "px-3", "4": "px-4", "6": "px-6", "8": "px-8", "12": "px-12", "16": "px-16", "24": "px-24" }
const PAD_Y: Record<string, string> = { "0": "py-0", "1": "py-1", "2": "py-2", "3": "py-3", "4": "py-4", "6": "py-6", "8": "py-8", "12": "py-10", "16": "py-12", "24": "py-14" }
const GAP: Record<string, string> = { "0": "gap-0", "1": "gap-1", "2": "gap-2", "3": "gap-3", "4": "gap-4", "6": "gap-6", "8": "gap-8", "12": "gap-10", "16": "gap-12", "24": "gap-14" }
const COLS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4", 5: "grid-cols-5", 6: "grid-cols-6" }
const MD_COLS: Record<number, string> = { 1: "@md:grid-cols-1", 2: "@md:grid-cols-2", 3: "@md:grid-cols-3", 4: "@md:grid-cols-4", 5: "@md:grid-cols-5", 6: "@md:grid-cols-6" }
const LG_COLS: Record<number, string> = { 1: "@3xl:grid-cols-1", 2: "@3xl:grid-cols-2", 3: "@3xl:grid-cols-3", 4: "@3xl:grid-cols-4", 5: "@3xl:grid-cols-5", 6: "@3xl:grid-cols-6" }
const FONT_SIZE: Record<string, string> = { xs: "text-xs", sm: "text-sm", base: "text-base", lg: "text-lg", xl: "text-xl", "2xl": "text-2xl", "3xl": "text-3xl", "4xl": "text-3xl", "5xl": "text-4xl" }
const MAX_W: Record<string, string> = { sm: "max-w-sm", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl", full: "max-w-none" }
const RADIUS: Record<string, string> = { none: "rounded-none", sm: "rounded-sm", md: "rounded-md", lg: "rounded-lg", full: "rounded-full" }
const ALIGN: Record<string, string> = { start: "items-start", center: "items-center", end: "items-end", stretch: "items-stretch" }
const JUSTIFY: Record<string, string> = { start: "justify-start", center: "justify-center", end: "justify-end", between: "justify-between" }
const TEXT_ALIGN: Record<string, string> = { left: "text-left", center: "text-center", right: "text-right" }
const WEIGHT: Record<string, string> = { regular: "font-normal", medium: "font-medium", semibold: "font-semibold", bold: "font-bold" }

function styleClasses(node: SiteNode): { className: string; css: React.CSSProperties } {
  const base: Style = node.style?.base ?? {}
  const md: Style = node.style?.md ?? {}
  const lg: Style = node.style?.lg ?? {}
  const classes: (string | undefined | false)[] = [
    base.paddingX && PAD_X[base.paddingX],
    base.paddingY && PAD_Y[base.paddingY],
    base.gap && GAP[base.gap],
    base.textAlign && TEXT_ALIGN[base.textAlign],
    base.align && ALIGN[base.align],
    base.justify && JUSTIFY[base.justify],
    base.fontSize && FONT_SIZE[base.fontSize],
    base.fontWeight && WEIGHT[base.fontWeight],
    base.maxWidth && cn(MAX_W[base.maxWidth], "mx-auto w-full"),
    base.radius && RADIUS[base.radius],
    base.border && "border",
    base.wrap && "flex-wrap",
    base.hidden && "hidden",
  ]
  if (node.type === "grid") classes.push("grid", COLS[base.columns ?? 1], md.columns ? MD_COLS[md.columns] : undefined, lg.columns ? LG_COLS[lg.columns] : undefined)
  if (node.type === "stack") classes.push("flex", base.direction === "row" ? "flex-row" : "flex-col")
  if (node.type === "container" || node.type === "page") classes.push("grid")
  const css: React.CSSProperties = {}
  if (base.background && base.background !== "transparent") css.background = `var(--site-${base.background})`
  if (base.color) css.color = `var(--site-${base.color})`
  if (base.border) css.borderColor = "var(--site-border)"
  return { className: cn(classes), css }
}

/** Títulos do site ficam abaixo do H1 da página do painel. */
function Heading({ level, children, className, style }: { level: number; children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const tag = (["h2", "h3", "h4", "h5", "h5"] as const)[Math.min(level - 1, 4)] ?? "h5"
  const size = ["text-3xl font-bold", "text-2xl font-semibold", "text-lg font-semibold", "text-base font-semibold"][level - 1] ?? "font-semibold"
  const Tag = tag
  return (
    <Tag className={cn(size, "leading-tight", className)} style={style}>
      {children}
    </Tag>
  )
}

function Placeholder({ description, ratio }: { description: string; ratio?: string | undefined }) {
  const aspect = { "1:1": "aspect-square", "4:3": "aspect-[4/3]", "3:2": "aspect-[3/2]", "16:9": "aspect-video", "3:4": "aspect-[3/4]" }[ratio ?? "4:3"]
  return (
    <div
      className={cn("flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center text-xs", aspect)}
      style={{ borderColor: "var(--site-border)", color: "var(--site-mutedText)", background: "var(--site-surface)" }}
    >
      <ImageIcon aria-hidden className="size-5" />
      <span>Imagem ilustrativa: {description}</span>
    </div>
  )
}

function Node({ node }: { node: SiteNode }): React.ReactNode {
  if (node.meta?.hidden) return null
  const { className, css } = styleClasses(node)
  const children = node.children?.map((c) => <Node key={c.id} node={c} />)
  switch (node.type) {
    case "page":
    case "container":
    case "stack":
    case "grid":
      return (
        <div className={className} style={css}>
          {children}
        </div>
      )
    case "section":
      return (
        <section aria-label={node.props.label ? `Seção ${node.props.label}` : undefined} className={className} style={css}>
          {children}
        </section>
      )
    case "heading":
      return (
        <Heading level={node.props.level} className={className} style={css}>
          {node.props.text}
        </Heading>
      )
    case "text":
      return (
        <p className={cn("leading-relaxed", className)} style={css}>
          {node.props.content.map((run, i) => (
            <span key={i} className={cn(run.bold && "font-semibold", run.italic && "italic", run.href && "underline")}>
              {run.text}
            </span>
          ))}
        </p>
      )
    case "image":
      return <Placeholder description={node.props.source.kind === "placeholder" ? node.props.source.description : node.props.alt} ratio={node.props.aspectRatio} />
    case "button": {
      const variant = node.props.variant
      const look: React.CSSProperties =
        variant === "primary"
          ? { background: "var(--site-primary)", color: "var(--site-onPrimary)" }
          : variant === "secondary"
            ? { background: "var(--site-secondary)", color: "var(--site-onSecondary)" }
            : { border: "1px solid var(--site-border)", color: "var(--site-text)" }
      return (
        <span className="inline-flex w-fit items-center rounded-md px-4 py-2 text-sm font-medium" style={look} title={`Link: ${node.props.href}`}>
          {node.props.label}
        </span>
      )
    }
    case "icon":
      return (
        <span className="inline-flex size-9 items-center justify-center rounded-md text-2xs font-medium uppercase" style={{ background: "var(--site-surface)", color: "var(--site-accent)" }}>
          {node.props.name.slice(0, 2)}
        </span>
      )
    case "list": {
      const Tag = node.props.ordered ? "ol" : "ul"
      return (
        <Tag className={cn("grid gap-1 pl-5 text-sm", node.props.ordered ? "list-decimal" : "list-disc")} style={css}>
          {node.props.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </Tag>
      )
    }
    case "header":
      return (
        <div className={cn("flex flex-wrap items-center justify-between gap-3", className)} style={css}>
          <span className="font-semibold">{node.props.brand}</span>
          <span className="flex flex-wrap items-center gap-4 text-sm">
            {node.props.links.map((l) => (
              <span key={`${l.href}-${l.label}`}>{l.label}</span>
            ))}
            {node.props.cta ? (
              <span className="rounded-md px-3 py-1.5 font-medium" style={{ background: "var(--site-primary)", color: "var(--site-onPrimary)" }}>
                {node.props.cta.label}
              </span>
            ) : null}
          </span>
        </div>
      )
    case "footer":
      return (
        <div className={cn("grid gap-3 text-sm", className)} style={css}>
          <span className="font-semibold">{node.props.brand}</span>
          {node.props.tagline ? <p style={{ color: "var(--site-mutedText)" }}>{node.props.tagline}</p> : null}
          <ul className="grid gap-1">
            {node.props.contact.map((c) => (
              <li key={`${c.icon}-${c.label}`}>{c.label}</li>
            ))}
          </ul>
          <p className="text-xs" style={{ color: "var(--site-mutedText)" }}>
            {node.props.legal}
          </p>
        </div>
      )
    case "form":
      return (
        <div className={cn("grid gap-3", className)} style={css} aria-label="Formulário de contato (pré-visualização)" role="group">
          {node.props.fields.map((f) => (
            <div key={f} className="h-9 rounded-md border px-3 text-sm leading-9" style={{ borderColor: "var(--site-border)", color: "var(--site-mutedText)" }}>
              {{ name: "Nome", email: "E-mail", phone: "Telefone", message: "Mensagem", company: "Empresa" }[f]}
            </div>
          ))}
          <span className="w-fit rounded-md px-4 py-2 text-sm font-medium" style={{ background: "var(--site-primary)", color: "var(--site-onPrimary)" }}>
            {node.props.submitLabel}
          </span>
        </div>
      )
    case "gallery":
      return (
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-3">
          {node.props.images.map((img, i) => (
            <Placeholder key={i} description={img.source.kind === "placeholder" ? img.source.description : img.alt} ratio="1:1" />
          ))}
        </div>
      )
    case "divider":
      return <hr style={{ borderColor: "var(--site-border)" }} />
  }
}

export function themeVars(colors: Palette): React.CSSProperties {
  return Object.fromEntries(Object.entries(colors).map(([k, v]) => [`--site-${k}`, v])) as React.CSSProperties
}

export function SitePreview({ theme, header, footer, root }: { theme: Theme; header: SiteNode | null; footer: SiteNode | null; root: SiteNode }) {
  return (
    <div
      className="@container overflow-hidden rounded-lg border border-border"
      style={{ ...themeVars(theme.colors), background: "var(--site-background)", color: "var(--site-text)" }}
    >
      {header ? <Node node={header} /> : null}
      <Node node={root} />
      {footer ? <Node node={footer} /> : null}
    </div>
  )
}

export function fontLabel(id: keyof typeof FONT_CATALOG): string {
  return FONT_CATALOG[id].label
}
