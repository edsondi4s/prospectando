import { FONT_CATALOG, type IconName, type Palette, type SiteNode, type Style, type Theme } from "@leadstudio/site-schema"
import { cn } from "@leadstudio/ui/cn"
import {
  Award, Briefcase, Calendar, Camera, Car, Check, Clock, Coffee, Dumbbell, GraduationCap, Heart, House, ImageIcon, Leaf, Mail,
  MapPin, MessageCircle, Music, PawPrint, Phone, Scissors, Shield, ShoppingBag, Sparkles, Star, Stethoscope, Truck, Users,
  Utensils, Wrench, type LucideIcon,
} from "lucide-react"
import type * as React from "react"

/**
 * Renderiza o SiteDocument (catálogo fechado de componentes com os tokens do
 * tema; todo texto é escapado pelo React). Dois modos:
 * - pré-visualização (painel): links não navegam e os títulos ficam abaixo do
 *   H1 da página do painel;
 * - público (link compartilhado): links e botões funcionam, seções têm âncora
 *   e os títulos usam o nível real. Os hrefs já foram validados pelo schema
 *   (http/https, mailto, tel, /caminho ou #âncora).
 */

export interface RenderMode {
  interactive: boolean
  /** Converte um caminho interno do site ("/servicos") em URL da página atual. */
  pageHref?: (path: string) => string
}

const PREVIEW: RenderMode = { interactive: false }

const ICONS: Record<IconName, LucideIcon> = {
  check: Check, star: Star, phone: Phone, mail: Mail, "map-pin": MapPin, clock: Clock, calendar: Calendar, heart: Heart,
  shield: Shield, sparkles: Sparkles, truck: Truck, wrench: Wrench, scissors: Scissors, utensils: Utensils, coffee: Coffee,
  stethoscope: Stethoscope, paw: PawPrint, car: Car, home: House, briefcase: Briefcase, "graduation-cap": GraduationCap,
  dumbbell: Dumbbell, leaf: Leaf, camera: Camera, music: Music, "shopping-bag": ShoppingBag, users: Users, award: Award,
  "message-circle": MessageCircle, instagram: Camera, facebook: Users, whatsapp: MessageCircle,
}

function linkProps(href: string, mode: RenderMode): { href: string; target?: string; rel?: string } {
  if (href.startsWith("/")) return { href: mode.pageHref ? mode.pageHref(href) : href }
  if (/^https?:/i.test(href)) return { href, target: "_blank", rel: "noopener noreferrer nofollow" }
  return { href }
}

/** Link no modo público; texto simples na pré-visualização. */
function MaybeLink({ href, mode, className, style, children }: { href?: string | undefined; mode: RenderMode; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  if (mode.interactive && href) {
    return (
      <a {...linkProps(href, mode)} className={cn("hover:opacity-90", className)} style={style}>
        {children}
      </a>
    )
  }
  return (
    <span className={className} style={style}>
      {children}
    </span>
  )
}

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

/** Na pré-visualização os títulos ficam abaixo do H1 da página do painel; no modo público usam o nível real. */
function Heading({ level, children, className, style, mode }: { level: number; children: React.ReactNode; className?: string; style?: React.CSSProperties; mode: RenderMode }) {
  const tags = mode.interactive ? (["h1", "h2", "h3", "h4", "h5"] as const) : (["h2", "h3", "h4", "h5", "h5"] as const)
  const tag = tags[Math.min(level - 1, 4)] ?? "h5"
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

function Node({ node, mode }: { node: SiteNode; mode: RenderMode }): React.ReactNode {
  if (node.meta?.hidden) return null
  const { className, css } = styleClasses(node)
  const children = node.children?.map((c) => <Node key={c.id} node={c} mode={mode} />)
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
        <section
          id={mode.interactive ? node.props.anchor : undefined}
          aria-label={node.props.label ? `Seção ${node.props.label}` : undefined}
          className={cn(className, mode.interactive && "scroll-mt-4")}
          style={css}
        >
          {children}
        </section>
      )
    case "heading":
      return (
        <Heading level={node.props.level} className={className} style={css} mode={mode}>
          {node.props.text}
        </Heading>
      )
    case "text":
      return (
        <p className={cn("leading-relaxed", className)} style={css}>
          {node.props.content.map((run, i) => (
            <MaybeLink key={i} href={run.href} mode={mode} className={cn(run.bold && "font-semibold", run.italic && "italic", run.href && "underline")}>
              {run.text}
            </MaybeLink>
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
        mode.interactive ? (
          <MaybeLink href={node.props.href} mode={mode} className="inline-flex w-fit items-center rounded-md px-4 py-2 text-sm font-medium" style={look}>
            {node.props.label}
          </MaybeLink>
        ) : (
          <span className="inline-flex w-fit items-center rounded-md px-4 py-2 text-sm font-medium" style={look} title={`Link: ${node.props.href}`}>
            {node.props.label}
          </span>
        )
      )
    }
    case "icon": {
      const Icon = ICONS[node.props.name] ?? Check
      return (
        <span className="inline-flex size-9 items-center justify-center rounded-md" style={{ background: "var(--site-background)", color: "var(--site-accent)" }}>
          <Icon aria-hidden className="size-5" />
        </span>
      )
    }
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
              <MaybeLink key={`${l.href}-${l.label}`} href={l.href} mode={mode}>
                {l.label}
              </MaybeLink>
            ))}
            {node.props.cta ? (
              <MaybeLink href={node.props.cta.href} mode={mode} className="rounded-md px-3 py-1.5 font-medium" style={{ background: "var(--site-primary)", color: "var(--site-onPrimary)" }}>
                {node.props.cta.label}
              </MaybeLink>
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
              <li key={`${c.icon}-${c.label}`}>
                <MaybeLink href={c.href} mode={mode}>
                  {c.label}
                </MaybeLink>
              </li>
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
          {mode.interactive ? (
            <p className="text-xs" style={{ color: "var(--site-mutedText)" }}>
              O formulário funciona no site publicado. Por enquanto, use os contatos ao lado.
            </p>
          ) : null}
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

export function SitePreview({
  theme,
  header,
  footer,
  root,
  mode = PREVIEW,
}: {
  theme: Theme
  header: SiteNode | null
  footer: SiteNode | null
  root: SiteNode
  mode?: RenderMode
}) {
  return (
    <div
      className={cn("@container overflow-hidden", mode.interactive ? "min-h-dvh" : "rounded-lg border border-border")}
      style={{ ...themeVars(theme.colors), background: "var(--site-background)", color: "var(--site-text)" }}
    >
      {header ? mode.interactive ? <header><Node node={header} mode={mode} /></header> : <Node node={header} mode={mode} /> : null}
      {mode.interactive ? (
        <main>
          <Node node={root} mode={mode} />
        </main>
      ) : (
        <Node node={root} mode={mode} />
      )}
      {footer ? mode.interactive ? <footer><Node node={footer} mode={mode} /></footer> : <Node node={footer} mode={mode} /> : null}
    </div>
  )
}

export function fontLabel(id: keyof typeof FONT_CATALOG): string {
  return FONT_CATALOG[id].label
}
