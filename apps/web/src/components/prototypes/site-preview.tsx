import {
  FONT_CATALOG,
  isFixedSizeStock,
  LAYOUT_DEFAULTS,
  STOCK_PROVIDER_LABEL,
  walk,
  type Backdrop,
  type FontId,
  type IconName,
  type Layout,
  type Palette,
  type Photo,
  type SectionContent,
  type SiteNode,
  type StockImage,
  type Style,
  type Theme,
  youtubeEmbedUrl,
  youtubeThumbUrl,
} from "@leadstudio/site-schema"
import { cn } from "@leadstudio/ui/cn"
import {
  ArrowDown, ArrowRight, ArrowUpRight, Award, Briefcase, Calendar, Camera, Car, Check, Clock, Coffee, Dumbbell, GraduationCap, Heart, House, ImageIcon, Leaf, Mail,
  MapPin, MessageCircle, Music, PawPrint, Phone, Scissors, Shield, ShoppingBag, Sparkles, Star, Stethoscope, Truck, Users,
  Menu, Plus, Utensils, Wrench, type LucideIcon,
} from "lucide-react"
import type * as React from "react"
import { assetUrl, stockSrc, stockVideoSrc } from "@/lib/site-assets"
import "./site-fonts"
import { SiteCarousel } from "./site-carousel"
import { HeroSlider } from "./site-hero-slider"
import { SiteLightbox } from "./site-lightbox"
import { ExtraHeader, isExtraHeaderVariant } from "./site-header-variants"
import { SiteMarquee, SiteMarqueeMedia } from "./site-marquee"
import { SiteLoader, type LoaderBrand } from "./site-loader"
import { BackdropVideo, BackdropYouTube, GlassFilter, SiteAnchors, SiteHeaderOverlay, SiteMotion } from "./site-motion"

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
  /**
   * Página montada fora do documento (ex.: item do catálogo): links "#âncora"
   * do menu e do rodapé passam a apontar para as seções desta página.
   */
  anchorPage?: string
  /**
   * Editor: marca cada seção com `data-section-id` (seleção por clique) e
   * mostra as seções ocultas na tela atual com transparência, em vez de some-las.
   */
  editor?: boolean
  /** Seção selecionada no editor (contorno). */
  selectedId?: string | null | undefined
  /** Desliga animações de entrada (configuração de velocidade do site). */
  reduceMotion?: boolean
  /** Remove o vídeo da abertura (configuração de velocidade do site). */
  disableHeroVideo?: boolean
}

const PREVIEW: RenderMode = { interactive: false }

/** O que todo nó precisa saber para renderizar: modo e escolhas do tema. */
interface Ctx {
  mode: RenderMode
  scale: Theme["typography"]["scale"]
  layout: Layout
  radius: Theme["radius"]
  /** Dentro de seção com foto/vídeo e camada escura: títulos maiores. */
  onMedia?: boolean
  /** Cabeçalho transparente por cima da abertura com foto (site navegável). */
  overlayHeader?: boolean
  /** Liquid glass ligado (o cabeçalho fica de vidro também no topo). */
  glass?: boolean
}

const FALLBACK: Record<"sans" | "serif" | "display", string> = {
  sans: "ui-sans-serif, system-ui, sans-serif",
  serif: "ui-serif, Georgia, serif",
  display: "ui-sans-serif, system-ui, sans-serif",
}

function fontStack(id: FontId): string {
  const f = FONT_CATALOG[id]
  return `"${f.label}", ${FALLBACK[f.category]}`
}

/** Raio dos cards/imagens e dos botões a partir do token do tema. */
const CARD_RADIUS: Record<Theme["radius"], string> = { none: "0px", sm: "4px", md: "8px", lg: "16px", full: "24px" }
const BUTTON_RADIUS: Record<Theme["radius"], string> = { none: "0px", sm: "4px", md: "8px", lg: "12px", full: "9999px" }
const BUTTON_SHAPE: Record<NonNullable<Theme["buttons"]>["shape"], string> = { square: "0px", rounded: "8px", pill: "9999px" }

/** Movimento e botões do tema viram atributos na raiz; o CSS (globals.css) aplica. */
function themeAttrs(theme: Theme): Record<string, string> {
  const m = theme.motion
  const b = theme.buttons
  return {
    ...(m ? { "data-motion": m.entrance, "data-speed": m.speed, "data-hover": m.hover, "data-hero-fx": m.hero } : {}),
    ...(b ? { "data-btn-fill": b.fill, "data-btn-text": b.text } : {}),
    ...(theme.look ? lookAttrs(theme.look) : {}),
  }
}

/** Estilo visual (rótulos, cards, botões, títulos, textura, rolagem) para o CSS. */
function lookAttrs(l: NonNullable<Theme["look"]>): Record<string, string> {
  return {
    "data-eyebrow": l.eyebrow, "data-cards": l.cards, "data-btn-look": l.buttons, "data-titles": l.titles, "data-bg": l.background, "data-scroll": l.scroll,
    ...(l.glass === "liquid" ? { "data-glass": "liquid" } : {}),
    ...(l.media === "arch" ? { "data-media": "arch" } : {}),
  }
}
const SHADOWS: Record<string, string | undefined> = {
  none: undefined,
  soft: "0 1px 2px rgb(0 0 0 / 0.06), 0 4px 12px rgb(0 0 0 / 0.06)",
  strong: "0 2px 4px rgb(0 0 0 / 0.08), 0 12px 32px rgb(0 0 0 / 0.14)",
}

const ICONS: Record<IconName, LucideIcon> = {
  check: Check, star: Star, phone: Phone, mail: Mail, "map-pin": MapPin, clock: Clock, calendar: Calendar, heart: Heart,
  shield: Shield, sparkles: Sparkles, truck: Truck, wrench: Wrench, scissors: Scissors, utensils: Utensils, coffee: Coffee,
  stethoscope: Stethoscope, paw: PawPrint, car: Car, home: House, briefcase: Briefcase, "graduation-cap": GraduationCap,
  dumbbell: Dumbbell, leaf: Leaf, camera: Camera, music: Music, "shopping-bag": ShoppingBag, users: Users, award: Award,
  "message-circle": MessageCircle, instagram: Camera, facebook: Users, whatsapp: MessageCircle,
}

function linkProps(href: string, mode: RenderMode): { href: string; target?: string; rel?: string } {
  if (href.startsWith("/")) return { href: mode.pageHref ? mode.pageHref(href) : href }
  if (href.startsWith("#") && mode.anchorPage) return { href: `${mode.pageHref ? mode.pageHref(mode.anchorPage) : mode.anchorPage}${href}` }
  if (/^https?:/i.test(href)) return { href, target: "_blank", rel: "noopener noreferrer nofollow" }
  return { href }
}

/** Link no modo público; texto simples na pré-visualização. */
function MaybeLink({ href, mode, className, style, children, btn }: { href?: string | undefined; mode: RenderMode; className?: string; style?: React.CSSProperties; children: React.ReactNode; btn?: string }) {
  const data = btn ? { "data-site-btn": btn } : {}
  if (mode.interactive && href) {
    return (
      <a {...linkProps(href, mode)} {...data} className={cn("hover:opacity-90", className)} style={style}>
        {children}
      </a>
    )
  }
  return (
    <span {...data} className={className} style={style}>
      {children}
    </span>
  )
}

const PAD_X: Record<string, string> = { "0": "px-0", "1": "px-1", "2": "px-2", "3": "px-3", "4": "px-5 @md:px-8", "6": "px-6", "8": "px-6 @md:px-8", "12": "px-12", "16": "px-16", "24": "px-24" }
const PAD_Y: Record<string, string> = { "0": "py-0", "1": "py-1", "2": "py-2", "3": "py-3", "4": "py-4", "6": "py-6", "8": "py-7 @md:py-8", "12": "py-12", "16": "py-16", "24": "py-20" }
const GAP: Record<string, string> = { "0": "gap-0", "1": "gap-1", "2": "gap-2", "3": "gap-3", "4": "gap-4", "6": "gap-6", "8": "gap-8", "12": "gap-10 @3xl:gap-16", "16": "gap-12 @3xl:gap-20", "24": "gap-14 @3xl:gap-24" }
const COLS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4", 5: "grid-cols-5", 6: "grid-cols-6" }
const MD_COLS: Record<number, string> = { 1: "@md:grid-cols-1", 2: "@md:grid-cols-2", 3: "@md:grid-cols-3", 4: "@md:grid-cols-4", 5: "@md:grid-cols-5", 6: "@md:grid-cols-6" }
const LG_COLS: Record<number, string> = { 1: "@3xl:grid-cols-1", 2: "@3xl:grid-cols-2", 3: "@3xl:grid-cols-3", 4: "@3xl:grid-cols-4", 5: "@3xl:grid-cols-5", 6: "@3xl:grid-cols-6" }
const MD_PAD_Y: Record<string, string> = { "0": "@md:py-0", "1": "@md:py-1", "2": "@md:py-2", "3": "@md:py-3", "4": "@md:py-4", "6": "@md:py-6", "8": "@md:py-8", "12": "@md:py-14", "16": "@md:py-20", "24": "@md:py-28" }
const FONT_SIZE: Record<string, string> = { xs: "text-xs", sm: "text-sm", base: "text-base", lg: "text-lg", xl: "text-xl", "2xl": "text-2xl", "3xl": "text-3xl", "4xl": "text-3xl @md:text-4xl @3xl:text-5xl", "5xl": "text-[2.6rem] leading-[1.05] @md:text-6xl @3xl:text-7xl" }
const LG_FONT_SIZE: Record<string, string> = { xs: "@3xl:text-xs", sm: "@3xl:text-sm", base: "@3xl:text-base", lg: "@3xl:text-lg", xl: "@3xl:text-xl", "2xl": "@3xl:text-2xl", "3xl": "@3xl:text-3xl", "4xl": "@3xl:text-4xl", "5xl": "@3xl:text-5xl" }
/** Escala tipográfica: desloca os tamanhos grandes um passo para baixo ou para cima. */
const SCALE_SHIFT: Record<Theme["typography"]["scale"], number> = { compact: -1, normal: 0, large: 1 }
const SIZE_ORDER = ["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl"] as const
function scaled(size: string, scale: Theme["typography"]["scale"]): string {
  const i = SIZE_ORDER.indexOf(size as (typeof SIZE_ORDER)[number])
  if (i < 0 || i < 4) return size
  return SIZE_ORDER[Math.min(SIZE_ORDER.length - 1, Math.max(4, i + SCALE_SHIFT[scale]))] ?? size
}
/** Tamanho dos títulos por nível quando o nó não define fontSize. */
const HEADING_SIZE: Record<Theme["typography"]["scale"], string[]> = {
  compact: ["text-3xl @3xl:text-4xl font-bold", "text-2xl @md:text-3xl @3xl:text-4xl font-semibold", "text-lg font-semibold", "text-base font-semibold"],
  normal: ["text-4xl @3xl:text-5xl font-bold", "text-3xl @md:text-4xl @3xl:text-5xl font-semibold", "text-xl font-semibold", "text-base font-semibold"],
  large: ["text-4xl @md:text-5xl @3xl:text-6xl font-bold", "text-3xl @md:text-5xl @3xl:text-6xl font-semibold", "text-2xl font-semibold", "text-lg font-semibold"],
}
const MAX_W: Record<string, string> = { sm: "max-w-sm", md: "max-w-xl", lg: "max-w-2xl", xl: "max-w-6xl", full: "max-w-none" }
const ALIGN: Record<string, string> = { start: "items-start", center: "items-center", end: "items-end", stretch: "items-stretch" }
const JUSTIFY: Record<string, string> = { start: "justify-start", center: "justify-center", end: "justify-end", between: "justify-between" }
const TEXT_ALIGN: Record<string, string> = { left: "text-left", center: "text-center", right: "text-right" }
const WEIGHT: Record<string, string> = { regular: "font-normal", medium: "font-medium", semibold: "font-semibold", bold: "font-bold" }

function styleClasses(node: SiteNode, ctx: Ctx): { className: string; css: React.CSSProperties } {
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
    base.fontSize && FONT_SIZE[scaled(base.fontSize, ctx.scale)],
    lg.fontSize && LG_FONT_SIZE[scaled(lg.fontSize, ctx.scale)],
    md.paddingY && MD_PAD_Y[md.paddingY],
    base.fontWeight && WEIGHT[base.fontWeight],
    base.maxWidth && cn(MAX_W[base.maxWidth], "mx-auto w-full"),
    base.border && "border",
    base.wrap && "flex-wrap",
  ]
  if (node.type === "grid") classes.push("grid", COLS[base.columns ?? 1], md.columns ? MD_COLS[md.columns] : undefined, lg.columns ? LG_COLS[lg.columns] : undefined)
  if (node.type === "stack") classes.push("flex", base.direction === "row" ? "flex-row" : "flex-col")
  if (node.type === "container" || node.type === "page") classes.push("grid")
  const css: React.CSSProperties = {}
  if (base.background && base.background !== "transparent") css.background = `var(--site-${base.background})`
  if (base.color) css.color = `var(--site-${base.color})`
  if (base.border) css.borderColor = "color-mix(in srgb, var(--site-border) 80%, transparent)"
  if (base.radius) css.borderRadius = base.radius === "none" ? 0 : base.radius === "full" ? 9999 : "var(--site-radius)"
  const shadow = base.shadow ? SHADOWS[base.shadow] : undefined
  if (shadow) css.boxShadow = shadow
  if (node.animation?.delayMs) (css as Record<string, string>)["--anim-delay"] = `${String(node.animation.delayMs)}ms`
  // Cards (blocos com fundo e respiro próprios) sobem levemente ao passar o mouse.
  if (node.type === "stack" && base.paddingX && base.radius && base.radius !== "full") {
    classes.push(base.background === "primary" && "site-card-filled", "site-card transition-[transform,box-shadow] duration-500 ease-[cubic-bezier(.2,.7,.2,1)] hover:-translate-y-1.5 hover:shadow-[0_24px_48px_-24px_rgb(0_0_0/0.35)]")
  }
  return { className: cn(classes), css }
}

/** Contorno de seleção/hover das seções no editor. */
function editorOutline(node: SiteNode, mode: RenderMode): string | false {
  if (!mode.editor) return false
  return node.id === mode.selectedId
    ? "cursor-pointer outline-3 -outline-offset-3 outline-sky-500"
    : "cursor-pointer hover:outline-2 hover:-outline-offset-2 hover:outline-dashed hover:outline-sky-500/70"
}

/** Atributo lido pelo SiteMotion para revelar o nó ao rolar a página. */
const anim = (node: SiteNode) => (node.animation ? { "data-anim": node.animation.kind } : {})

/**
 * Visibilidade por tela (celular < @md, tablet @md, computador @3xl). Um
 * invólucro `display: contents` não altera o layout do nó quando visível.
 * Cada breakpoint herda o anterior quando não definido.
 */
function visibilityClass(node: SiteNode, editor: boolean): string | null {
  const base = Boolean(node.style?.base.hidden)
  const md = node.style?.md?.hidden ?? base
  const lg = node.style?.lg?.hidden ?? md
  if (!base && !md && !lg) return null
  // Classes literais (o Tailwind só gera as que aparecem no código-fonte).
  const cls = editor
    ? [base ? "block opacity-35" : "contents opacity-100", md ? "@md:block @md:opacity-35" : "@md:contents @md:opacity-100", lg ? "@3xl:block @3xl:opacity-35" : "@3xl:contents @3xl:opacity-100"]
    : [base ? "hidden" : "contents", md ? "@md:hidden" : "@md:contents", lg ? "@3xl:hidden" : "@3xl:contents"]
  return cn(cls)
}

const ASPECT: Record<string, string> = { "1:1": "aspect-square", "4:3": "aspect-[4/3]", "3:2": "aspect-[3/2]", "16:9": "aspect-video", "3:4": "aspect-[3/4]" }
const WIDTHS = [480, 800, 1200, 1600, 2000]

function srcSet(photo: StockImage): string {
  return WIDTHS.filter((w) => w <= photo.width).map((w) => `${stockSrc(photo.url, w)} ${String(w)}w`).join(", ")
}

/** Atributos de <img> da foto: banco licenciado com tamanhos responsivos; enviada pelo usuário em tamanho único (já otimizada no envio). */
function photoImgProps(photo: Photo, width: number): { src: string; srcSet?: string } {
  if (photo.kind === "asset") return { src: assetUrl(photo.path) }
  // Cópia antiga do Pixabay: tamanho único (até 1280 px), servida pelo Supabase.
  if (isFixedSizeStock(photo.url)) return { src: stockSrc(photo.url, width) }
  return { src: stockSrc(photo.url, width), srcSet: srcSet(photo) }
}

/** Foto real (banco licenciado ou enviada): cor média enquanto carrega, crédito discreto do banco. */
function StockPhoto({ photo, alt, ratio, priority, className, style, credit = true, fill = false }: {
  photo: Photo
  alt: string
  ratio?: string | undefined
  priority?: boolean | undefined
  className?: string
  style?: React.CSSProperties
  credit?: boolean
  fill?: boolean
}) {
  return (
    <figure
      className={cn("group relative overflow-hidden", fill ? "h-full" : ASPECT[ratio ?? "4:3"], className)}
      style={{ background: photo.avgColor ?? "var(--site-surface)", borderRadius: "var(--site-radius)", ...style }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- CDN do banco de imagens já entrega o tamanho pedido */}
      <img
        {...photoImgProps(photo, 1200)}
        sizes="(min-width: 1024px) 50vw, 100vw"
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
      />
      {credit && photo.kind === "stock" ? (
        <figcaption className="pointer-events-none absolute right-2 bottom-2 rounded bg-black/45 px-1.5 py-0.5 text-[10px] text-white opacity-0 transition-opacity group-hover:opacity-100">
          Foto: {photo.credit.name} / {STOCK_PROVIDER_LABEL[photo.provider]}
        </figcaption>
      ) : null}
    </figure>
  )
}

const OVERLAY: Record<Backdrop["overlay"], string | undefined> = {
  dark: "linear-gradient(180deg, rgb(0 0 0 / 0.62) 0%, rgb(0 0 0 / 0.42) 45%, rgb(0 0 0 / 0.72) 100%)",
  brand: "color-mix(in srgb, var(--site-primary) 86%, transparent)",
  none: undefined,
}

/** Fundo sem foto: degradê com as cores da marca (até o usuário escolher uma foto). */
const BRAND_BACKDROP =
  "radial-gradient(90% 120% at 85% 0%, color-mix(in srgb, var(--site-accent) 55%, transparent) 0%, transparent 60%), radial-gradient(80% 100% at 0% 100%, color-mix(in srgb, var(--site-secondary) 60%, transparent) 0%, transparent 65%), linear-gradient(135deg, var(--site-primary), color-mix(in srgb, var(--site-primary) 55%, var(--site-text)))"

/** Fundo com foto (e vídeo) e camada para legibilidade; sobre a camada escura o texto fica claro. */
function BackdropLayer({ backdrop, hero, video }: { backdrop: Backdrop; hero: boolean; video: boolean }) {
  // Carrossel: as fotos ficam no HeroSlider, por baixo desta camada (só a película escura fica aqui).
  const slider = Boolean(backdrop.image && backdrop.slides?.length)
  return (
    <div
      aria-hidden
      className="absolute inset-0 -z-10 overflow-hidden"
      style={{ background: slider ? undefined : backdrop.image ? (backdrop.image.avgColor ?? "var(--site-primary)") : BRAND_BACKDROP }}
    >
      {backdrop.image && !slider ? (
        // eslint-disable-next-line @next/next/no-img-element -- fundo decorativo servido pela CDN do banco de imagens
        <img
          {...photoImgProps(backdrop.image, 1600)}
          sizes="100vw"
          alt=""
          loading={hero ? "eager" : "lazy"}
          decoding="async"
          className={cn("absolute inset-0 size-full object-cover", hero && "site-hero-media")}
        />
      ) : null}
      {!backdrop.image && backdrop.video?.provider === "youtube" ? (
        // eslint-disable-next-line @next/next/no-img-element -- miniatura pública do vídeo enquanto o player carrega
        <img src={youtubeThumbUrl(backdrop.video.id)} alt="" loading={hero ? "eager" : "lazy"} decoding="async" className="absolute inset-0 size-full scale-110 object-cover" />
      ) : null}
      {video && backdrop.video ? (
        backdrop.video.provider === "youtube" ? (
          <BackdropYouTube src={youtubeEmbedUrl(backdrop.video)} crop={backdrop.video.crop === true} />
        ) : (
          <BackdropVideo src={stockVideoSrc(backdrop.video.url)} poster={stockSrc(backdrop.video.poster.url, 1600)} />
        )
      ) : null}
      {OVERLAY[backdrop.overlay] ? <div className="absolute inset-0" style={{ background: OVERLAY[backdrop.overlay] }} /> : null}
    </div>
  )
}

const ON_DARK = {
  "--site-text": "#ffffff",
  "--site-mutedText": "rgb(255 255 255 / 0.86)",
  // Sobre a foto escura o texto é sempre claro (mesmo se a seção pedia a cor de contraste da marca).
  color: "#ffffff",
} as React.CSSProperties

/** Na pré-visualização os títulos ficam abaixo do H1 da página do painel; no modo público usam o nível real. */
function Heading({ level, sized, children, className, style, ctx, anim: animNode }: { level: number; sized: boolean; children: React.ReactNode; className?: string; style?: React.CSSProperties; ctx: Ctx; anim?: SiteNode }) {
  const tags = ctx.mode.interactive ? (["h1", "h2", "h3", "h4", "h5"] as const) : (["h2", "h3", "h4", "h5", "h5"] as const)
  const tag = tags[Math.min(level - 1, 4)] ?? "h5"
  const size = sized ? (level === 1 ? "font-bold" : "font-semibold") : (HEADING_SIZE[ctx.scale][level - 1] ?? "font-semibold")
  const upper = ctx.layout.headings === "uppercase" && level <= 3
  const Tag = tag
  return (
    <Tag
      className={cn(size, level <= 2 ? "leading-[1.08]" : "leading-snug", "text-balance", upper ? "tracking-wide uppercase" : level <= 2 && "tracking-[-0.02em]", ctx.onMedia && level === 1 && "drop-shadow-[0_2px_24px_rgb(0_0_0/0.35)]", className)}
      style={{ fontFamily: "var(--site-font-heading)", ...style }}
      {...(animNode ? anim(animNode) : {})}
    >
      {children}
    </Tag>
  )
}

/** Sem foto: composição em degradê com as cores da marca, em vez de caixa tracejada. */
/** Parte de baixo da abertura "vitrine": nota do Google, etiquetas de serviços e barra com o lugar. */
function ShowcaseBottom({ content, rating }: { content: SectionContent<"hero">; rating?: { value: number; count: number } | undefined }) {
  const tags = content.tags ?? []
  return (
    <div className="relative mx-auto grid w-full max-w-6xl gap-6 pt-10">
      <div className="flex flex-wrap items-end justify-between gap-6">
        {rating ? (
          <div className="site-glass-card grid w-56 gap-1.5 rounded-2xl p-4 text-sm">
            <span className="leading-snug">Avaliação dos clientes no Google</span>
            <span className="flex items-center gap-1.5 font-semibold">
              <Star aria-hidden className="size-4 fill-[#f5b400] text-[#f5b400]" />
              {rating.value.toFixed(1).replace(".", ",")}
              <span className="font-normal opacity-75">({rating.count} avaliações)</span>
            </span>
          </div>
        ) : (
          <span />
        )}
        {tags.length > 0 ? (
          <ul aria-label="Serviços" className="flex max-w-xl flex-wrap justify-end gap-2">
            {tags.map((t, i) => (
              <li key={i} className={cn("site-chip rounded-full px-4 py-2 text-sm", i === 0 && "site-chip-active")}>{t}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-4 border-t pt-4 text-sm" style={{ borderColor: "color-mix(in srgb, currentColor 28%, transparent)" }}>
        <span className="opacity-85">{content.eyebrow || "\u00a0"}</span>
        <span className="flex items-center gap-1.5 opacity-85">Role para ver mais <ArrowDown aria-hidden className="size-4" /></span>
      </div>
    </div>
  )
}

function Placeholder({ description, ratio, fill = false }: { description: string; ratio?: string | undefined; fill?: boolean }) {
  const aspect = fill ? "h-full" : ASPECT[ratio ?? "4:3"]
  return (
    <div
      role="img"
      aria-label={`Imagem ilustrativa: ${description}`}
      className={cn("relative isolate flex items-end overflow-hidden p-5", aspect)}
      style={{
        borderRadius: "var(--site-radius)",
        background:
          "radial-gradient(120% 90% at 85% 10%, color-mix(in srgb, var(--site-accent) 38%, transparent) 0%, transparent 60%), radial-gradient(90% 80% at 10% 100%, color-mix(in srgb, var(--site-primary) 55%, transparent) 0%, transparent 70%), linear-gradient(140deg, color-mix(in srgb, var(--site-primary) 22%, var(--site-surface)), color-mix(in srgb, var(--site-secondary) 70%, var(--site-surface)))",
      }}
    >
      <ImageIcon aria-hidden className="absolute top-1/2 left-1/2 -z-10 size-24 -translate-x-1/2 -translate-y-1/2 opacity-15" style={{ color: "var(--site-primary)" }} />
      <span className="rounded-full px-3 py-1 text-[11px] font-medium backdrop-blur-sm" style={{ background: "color-mix(in srgb, var(--site-background) 75%, transparent)", color: "var(--site-mutedText)" }}>
        Foto ilustrativa · {description}
      </span>
    </div>
  )
}

/** Papéis tipográficos do nó de texto. */
const TEXT_VARIANT: Record<string, string> = {
  eyebrow: "text-xs font-semibold tracking-[0.18em] uppercase",
  lead: "text-lg leading-relaxed @3xl:text-xl",
  stat: "text-3xl font-semibold tracking-tight @3xl:text-4xl",
  label: "text-xs font-medium tracking-[0.12em] uppercase",
}

type HeaderNode = Extract<SiteNode, { type: "header" }>
type FooterNode = Extract<SiteNode, { type: "footer" }>
type AssetLogo = NonNullable<HeaderNode["props"]["logo"]>

const LOGO_HEIGHT = { sm: 32, md: 40, lg: 52 } as const

/** Logotipo enviado: altura fixa (sem salto de layout), largura proporcional, sem corte. */
function Logo({ logo, alt, size }: { logo: AssetLogo; alt: string; size: keyof typeof LOGO_HEIGHT }) {
  const height = LOGO_HEIGHT[size]
  const width = Math.max(1, Math.round((logo.width * height) / logo.height))
  return (
    // eslint-disable-next-line @next/next/no-img-element -- imagem já otimizada no envio, servida pelo Storage
    <img src={assetUrl(logo.path)} alt={alt} width={width} height={height} decoding="async" className="block w-auto max-w-[200px] shrink-0 object-contain" style={{ height }} />
  )
}

/** Marca do cabeçalho: logotipo (com ou sem o nome) ou a inicial em destaque. */
function Brand({ node, ctx, onBrand, centered = false }: { node: HeaderNode; ctx: Ctx; onBrand: boolean; centered?: boolean }) {
  const { logo, brand } = node.props
  const showName = !logo || node.props.showBrand !== false
  const content = (
    <span className={cn("flex min-w-0 items-center gap-3", centered && "justify-center")}>
      {logo ? (
        <Logo logo={logo} alt={showName ? "" : brand} size={node.props.logoSize ?? "md"} />
      ) : (
        <span aria-hidden className="grid size-9 shrink-0 place-items-center text-sm font-bold" style={{ background: onBrand ? "var(--site-onPrimary)" : "var(--site-primary)", color: onBrand ? "var(--site-primary)" : "var(--site-onPrimary)", borderRadius: "var(--site-btn-radius)", fontFamily: "var(--site-font-heading)" }}>
          {brand.trim().charAt(0).toUpperCase()}
        </span>
      )}
      {showName ? (
        <span className={cn("truncate text-lg font-bold", ctx.layout.headings === "uppercase" && "tracking-wide uppercase")} style={{ fontFamily: "var(--site-font-heading)" }}>
          {brand}
        </span>
      ) : null}
    </span>
  )
  // A marca leva ao início da página (no site publicado).
  return ctx.mode.interactive ? <a href="#inicio" aria-label={showName ? undefined : brand} className="min-w-0">{content}</a> : content
}

function SiteHeader({ node, ctx, className, css }: { node: HeaderNode; ctx: Ctx; className: string; css: React.CSSProperties }) {
  const mode = ctx.mode
  const variant = node.props.variant ?? "classic"
  const onBrand = node.style?.base.background === "primary"
  const ctaLook: React.CSSProperties = onBrand
    ? { background: "var(--site-onPrimary)", color: "var(--site-primary)" }
    : node.style?.base.background === "text"
      ? { background: "var(--site-background)", color: "var(--site-text)" }
      : { background: "var(--site-primary)", color: "var(--site-onPrimary)" }
  const glass: React.CSSProperties = mode.interactive && css.background
    ? { background: `color-mix(in srgb, ${String(css.background)} 82%, transparent)` }
    : {}
  const links = node.props.links.map((l) => (
    <MaybeLink key={`${l.href}-${l.label}`} href={l.href} mode={mode} className="relative py-1 opacity-85 transition-opacity after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-current after:transition-transform hover:opacity-100 hover:after:scale-x-100">
      {l.label}
    </MaybeLink>
  ))
  const cta = node.props.cta ? (
    <MaybeLink href={node.props.cta.href} mode={mode} btn="primary" className="hidden h-10 items-center px-5 font-semibold whitespace-nowrap transition hover:-translate-y-0.5 hover:brightness-110 @md:inline-flex" style={{ ...ctaLook, borderRadius: "var(--site-btn-radius)" }}>
      {node.props.cta.label}
    </MaybeLink>
  ) : null
  // Compacto: menu recolhido em qualquer tela; nos demais, só no celular.
  const menu = node.props.links.length > 0 ? (
    <details className={cn("site-menu relative", variant !== "compact" && "@3xl:hidden")}>
      <summary className="grid size-10 cursor-pointer list-none place-items-center [&::-webkit-details-marker]:hidden" style={{ borderRadius: "var(--site-btn-radius)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 25%, transparent)" }}>
        <Menu aria-hidden className="size-5" />
        <span className="sr-only">Abrir menu</span>
      </summary>
      <span className="site-menu-panel absolute top-12 right-0 z-50 grid min-w-52 gap-1 p-3 text-base shadow-2xl" style={{ background: "var(--site-background)", color: "var(--site-text)", borderRadius: "var(--site-radius)" }}>
        {node.props.links.map((l) => (
          <MaybeLink key={`m-${l.href}-${l.label}`} href={l.href} mode={mode} className="px-3 py-2">
            {l.label}
          </MaybeLink>
        ))}
        {node.props.cta ? (
          <MaybeLink href={node.props.cta.href} mode={mode} className="mt-1 px-3 py-2.5 text-center font-semibold" style={{ background: "var(--site-primary)", color: "var(--site-onPrimary)", borderRadius: "var(--site-btn-radius)" }}>
            {node.props.cta.label}
          </MaybeLink>
        ) : null}
      </span>
    </details>
  ) : null
  const shell = cn(
    className,
    "border-x-0 border-t-0 py-0",
    "site-header-shell",
    mode.interactive && "backdrop-blur-xl backdrop-saturate-150",
    // Sobre a abertura com foto e no topo da página: transparente, texto claro
    // (com liquid glass o vidro continua visível no topo).
    ctx.overlayHeader &&
      (ctx.glass
        ? "transition-colors duration-300 group-data-[top]/hdr:!text-white"
        : "transition-[background-color,color,border-color,backdrop-filter] duration-300 group-data-[top]/hdr:!border-transparent group-data-[top]/hdr:!bg-transparent group-data-[top]/hdr:!text-white group-data-[top]/hdr:backdrop-blur-none"),
  )
  const shellStyle = { ...css, ...glass, borderColor: "color-mix(in srgb, currentColor 12%, transparent)" }

  if (isExtraHeaderVariant(variant)) {
    return (
      <ExtraHeader
        variant={variant}
        shell={shell}
        shellStyle={shellStyle}
        brand={<Brand node={node} ctx={ctx} onBrand={onBrand} />}
        centeredBrand={<Brand node={node} ctx={ctx} onBrand={onBrand} centered />}
        links={links}
        cta={cta}
        menu={menu}
        panelLinks={node.props.links.map((l, i) => (
          <MaybeLink key={`p-${l.href}-${l.label}`} href={l.href} mode={mode} className="site-menu-link" style={{ "--i": i } as React.CSSProperties}>
            <span aria-hidden className="site-menu-num">{String(i + 1).padStart(2, "0")}</span>
            <span className="site-menu-label">{l.label}</span>
            <ArrowRight aria-hidden className="site-menu-arrow" />
          </MaybeLink>
        ))}
        panelCta={node.props.cta ? (
          <MaybeLink href={node.props.cta.href} mode={mode} className="inline-flex px-7 py-3.5 font-semibold" style={{ background: "var(--site-background)", color: "var(--site-text)", borderRadius: "var(--site-btn-radius)" }}>
            {node.props.cta.label}
          </MaybeLink>
        ) : null}
        interactive={mode.interactive}
      />
    )
  }
  if (variant === "centered") {
    return (
      <div className={shell} style={shellStyle}>
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 @3xl:hidden">
          <Brand node={node} ctx={ctx} onBrand={onBrand} />
          <span className="flex items-center gap-4 text-sm font-medium">{cta}{menu}</span>
        </div>
        <div className="mx-auto hidden w-full max-w-6xl justify-items-center gap-3 pt-5 pb-4 @3xl:grid">
          <Brand node={node} ctx={ctx} onBrand={onBrand} centered />
          <nav aria-label="Principal" className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 text-sm font-medium">
            {links}
            {node.props.cta ? <span className="ml-2">{cta}</span> : null}
          </nav>
        </div>
      </div>
    )
  }
  return (
    <div className={shell} style={shellStyle}>
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 @3xl:h-20">
        <Brand node={node} ctx={ctx} onBrand={onBrand} />
        <span className="flex items-center gap-7 text-sm font-medium">
          {variant === "classic" ? <nav aria-label="Principal" className="hidden items-center gap-7 @3xl:flex">{links}</nav> : null}
          {cta}
          {menu}
        </span>
      </div>
    </div>
  )
}

function SiteFooter({ node, ctx, className, css }: { node: FooterNode; ctx: Ctx; className: string; css: React.CSSProperties }) {
  const mode = ctx.mode
  const variant = node.props.variant ?? "columns"
  const soft = { color: "color-mix(in srgb, currentColor 68%, transparent)" }
  const brand = (
    <span className="flex items-center gap-3">
      {node.props.logo ? <Logo logo={node.props.logo} alt="" size="md" /> : null}
      <span className="text-2xl font-semibold tracking-tight" style={{ fontFamily: "var(--site-font-heading)" }}>{node.props.brand}</span>
    </span>
  )
  const linkList = (className?: string) => node.props.links.map((l) => (
    <MaybeLink key={`${l.href}-${l.label}`} href={l.href} mode={mode} className={cn("w-fit hover:underline", className)}>
      {l.label}
    </MaybeLink>
  ))
  const contactItem = (c: FooterNode["props"]["contact"][number]) => {
    const Icon = ICONS[c.icon] ?? Check
    return (
      <span key={`${c.icon}-${c.label}`} className="flex items-start gap-2.5">
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0" style={soft} />
        <MaybeLink href={c.href} mode={mode} className="hover:underline">{c.label}</MaybeLink>
      </span>
    )
  }
  const toTop = mode.interactive ? (
    <a href="#inicio" className="inline-flex items-center gap-1 hover:underline">
      Voltar ao topo <ArrowUpRight aria-hidden className="size-3.5 -rotate-45" />
    </a>
  ) : null
  const bottom = (
    <div className={cn("mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 border-t pt-6 text-xs", variant === "centered" ? "mt-10 justify-center text-center" : "mt-14 justify-between")} style={{ ...soft, borderColor: "color-mix(in srgb, currentColor 18%, transparent)" }}>
      <p>{node.props.legal}</p>
      {toTop}
    </div>
  )

  if (variant === "compact") {
    return (
      <div className={cn("text-sm", className)} style={{ ...css, paddingTop: "2.5rem", paddingBottom: "2.5rem" }}>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 @3xl:flex-row @3xl:items-center @3xl:justify-between">
          {brand}
          {node.props.links.length > 0 ? <nav aria-label="Rodapé" className="flex flex-wrap gap-x-6 gap-y-2">{linkList()}</nav> : null}
        </div>
        <div className="mx-auto mt-8 flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 border-t pt-5 text-xs" style={{ ...soft, borderColor: "color-mix(in srgb, currentColor 18%, transparent)" }}>
          <p>{node.props.legal}</p>
          <span className="flex flex-wrap gap-x-5 gap-y-1">
            {node.props.contact.filter((c) => c.icon !== "map-pin").map((c) => (
              <MaybeLink key={`${c.icon}-${c.label}`} href={c.href} mode={mode} className="hover:underline">{c.label}</MaybeLink>
            ))}
          </span>
        </div>
      </div>
    )
  }
  if (variant === "centered") {
    return (
      <div className={cn("text-sm", className)} style={css}>
        <div className="mx-auto grid w-full max-w-3xl justify-items-center gap-6 text-center">
          {brand}
          {node.props.tagline ? <p className="max-w-md text-base leading-relaxed" style={soft}>{node.props.tagline}</p> : null}
          {node.props.links.length > 0 ? <nav aria-label="Rodapé" className="flex flex-wrap justify-center gap-x-7 gap-y-2 font-medium">{linkList()}</nav> : null}
          {node.props.contact.length > 0 ? <div className="flex flex-wrap justify-center gap-x-7 gap-y-3">{node.props.contact.map(contactItem)}</div> : null}
        </div>
        {bottom}
      </div>
    )
  }
  return (
    <div className={cn("text-sm", className)} style={css}>
      <div className="mx-auto grid w-full max-w-6xl gap-12 @3xl:grid-cols-[1.4fr_1fr_1fr]">
        <div className="grid content-start gap-4">
          {brand}
          {node.props.tagline ? <p className="max-w-sm text-base leading-relaxed" style={soft}>{node.props.tagline}</p> : null}
        </div>
        {node.props.links.length > 0 ? (
          <nav aria-label="Rodapé" className="grid content-start gap-3">
            <span className="text-xs font-semibold tracking-[0.16em] uppercase" style={soft}>Navegação</span>
            {linkList()}
          </nav>
        ) : null}
        {node.props.contact.length > 0 ? (
          <div className="grid content-start gap-3">
            <span className="text-xs font-semibold tracking-[0.16em] uppercase" style={soft}>Contato</span>
            {node.props.contact.map(contactItem)}
          </div>
        ) : null}
      </div>
      {bottom}
    </div>
  )
}

function Node({ node, ctx }: { node: SiteNode; ctx: Ctx }): React.ReactNode {
  if (node.meta?.hidden) return null
  const visibility = visibilityClass(node, Boolean(ctx.mode.editor))
  if (visibility) {
    return (
      <div className={visibility}>
        <NodeInner node={node} ctx={ctx} />
      </div>
    )
  }
  return <NodeInner node={node} ctx={ctx} />
}

function NodeInner({ node, ctx }: { node: SiteNode; ctx: Ctx }): React.ReactNode {
  const mode = ctx.mode
  const { className, css } = styleClasses(node, ctx)
  const children = node.children?.map((c) => <Node key={c.id} node={c} ctx={ctx} />)
  switch (node.type) {
    case "grid":
      if (node.props.layout === "carousel") return <SiteCarousel controls={ctx.mode.interactive} label="Itens (role para o lado)" items={node.children?.map((c) => <Node key={c.id} node={c} ctx={ctx} />) ?? []} />
      return (
        <div className={cn(className, node.props.layout === "stack" && "site-stack")} style={css} {...anim(node)}>
          {children}
        </div>
      )
    case "stack":
      return (
        <div className={cn(className, node.props.sticky && "site-sticky")} style={css} {...anim(node)}>
          {children}
        </div>
      )
    case "page":
    case "container":
      return (
        <div className={className} style={css} {...anim(node)}>
          {children}
        </div>
      )
    case "section": {
      const backdrop = node.props.backdrop
      if (backdrop) {
        const hero = node.props.label === "hero"
        const dark = backdrop.overlay === "dark"
        const inner: Ctx = { ...ctx, onMedia: dark && hero }
        const showVideo = Boolean(backdrop.video) && !mode.disableHeroVideo && !mode.editor
        const source = node.props.source
        const showcase = hero && source?.variant === "showcase"
        const sectionEl = (
          <section
            {...(mode.editor ? { "data-section-id": node.id } : {})}
            id={mode.interactive ? node.props.anchor : undefined}
            aria-label={node.props.label ? `Seção ${node.props.label}` : undefined}
            className={cn(
              showcase ? "site-showcase flex flex-col justify-between rounded-[1.75rem] @3xl:rounded-[2.25rem]" : "flex items-center",
              className,
              "relative isolate overflow-hidden",
              dark && "site-on-media",
              hero && (mode.interactive ? (showcase ? "min-h-[calc(100svh-1rem)] @3xl:min-h-[calc(100svh-2rem)]" : "min-h-[82svh]") : showcase ? "min-h-[640px]" : "min-h-[560px]"),
              mode.interactive && "scroll-mt-20",
              editorOutline(node, mode),
            )}
            style={{ ...css, background: undefined, ...(dark ? ON_DARK : {}) }}
          >
            <BackdropLayer backdrop={backdrop} hero={hero} video={showVideo} />
            {backdrop.image && backdrop.slides?.length ? (
              <HeroSlider
                autoplay={mode.interactive && !mode.editor && !mode.reduceMotion}
                images={[backdrop.image, ...backdrop.slides].map((p) => ({ ...photoImgProps(p, 1600), avgColor: p.avgColor }))}
              />
            ) : null}
            {/* Com o cabeçalho por cima da foto, o conteúdo desce a altura dele. */}
            <div className={cn("w-full", hero && ctx.overlayHeader && "pt-[var(--site-header-h,4rem)] @3xl:pt-[var(--site-header-h,5rem)]")}>
              {node.children?.map((c) => <Node key={c.id} node={c} ctx={inner} />)}
            </div>
            {showcase && source ? <ShowcaseBottom content={source.content as SectionContent<"hero">} rating={source.rating} /> : null}
            {showVideo && backdrop.video && backdrop.video.provider !== "youtube" ? (
              <span className="absolute right-3 bottom-2 text-[10px] text-white/70">Vídeo: {backdrop.video.credit.name} / {STOCK_PROVIDER_LABEL[backdrop.video.provider]}</span>
            ) : backdrop.image?.kind === "stock" ? (
              <span className="absolute right-3 bottom-2 text-[10px] text-white/70">Foto: {backdrop.image.credit.name} / {STOCK_PROVIDER_LABEL[backdrop.image.provider]}</span>
            ) : null}
          </section>
        )
        // Vitrine: a abertura vira um card arredondado, afastado das bordas da página.
        return showcase ? <div className="p-2 @3xl:p-4">{sectionEl}</div> : sectionEl
      }
      return (
        <section
          {...(mode.editor ? { "data-section-id": node.id } : {})}
          id={mode.interactive ? node.props.anchor : undefined}
          aria-label={node.props.label ? `Seção ${node.props.label}` : undefined}
          className={cn(className, mode.interactive && "scroll-mt-20", editorOutline(node, mode))}
          style={css}
        >
          {node.props.label === "gallery" && mode.interactive && !mode.editor ? <SiteLightbox>{children}</SiteLightbox> : children}
        </section>
      )
    }
    case "heading":
      return (
        <Heading level={node.props.level} sized={Boolean(node.style?.base.fontSize)} className={className} style={css} ctx={ctx} anim={node}>
          {node.props.text}
        </Heading>
      )
    case "text":
      return (
        <p className={cn("leading-relaxed", node.props.variant && TEXT_VARIANT[node.props.variant], node.props.variant === "eyebrow" && "site-eyebrow flex items-center gap-3", className)} style={css} {...anim(node)}>
          {node.props.variant === "eyebrow" ? <span aria-hidden className="site-eyebrow-mark h-px w-8 shrink-0 bg-current opacity-60" /> : null}
          {node.props.content.map((run, i) => (
            <MaybeLink key={i} href={run.href} mode={mode} className={cn(run.bold && "font-semibold", run.italic && "italic", run.href && "underline decoration-1 underline-offset-4 hover:decoration-2")}>
              {run.text}
            </MaybeLink>
          ))}
        </p>
      )
    case "image": {
      const source = node.props.source
      const image =
        source.kind !== "placeholder" ? (
          <StockPhoto photo={source} alt={node.props.alt} ratio={node.props.aspectRatio} priority={node.props.priority} style={css.boxShadow ? { boxShadow: css.boxShadow } : undefined} />
        ) : (
          <Placeholder description={source.kind === "placeholder" ? source.description : node.props.alt} ratio={node.props.aspectRatio} />
        )
      return node.animation ? <div {...anim(node)}>{image}</div> : image
    }
    case "button": {
      const variant = node.props.variant
      const look: React.CSSProperties =
        variant === "primary"
          ? { background: "var(--site-primary)", color: "var(--site-onPrimary)" }
          : variant === "secondary"
            ? { background: "var(--site-secondary)", color: "var(--site-onSecondary)" }
            : { boxShadow: "inset 0 0 0 1.5px color-mix(in srgb, currentColor 40%, transparent)", color: css.color ?? "var(--site-text)" }
      const cls = cn(
        "group/btn inline-flex h-13 w-fit items-center gap-2 px-7 text-[15px] font-semibold transition duration-300 ease-out hover:-translate-y-0.5 active:translate-y-0",
        variant === "outline" ? "hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)]" : "shadow-[0_10px_30px_-12px_rgb(0_0_0/0.45)] hover:shadow-[0_16px_36px_-12px_rgb(0_0_0/0.5)] hover:brightness-110",
      )
      const inner = (
        <>
          {node.props.label}
          {variant !== "outline" ? <ArrowRight aria-hidden className="site-btn-arrow size-4 transition-transform duration-300 group-hover/btn:translate-x-1" /> : null}
        </>
      )
      return mode.interactive ? (
        <MaybeLink href={node.props.href} mode={mode} btn={variant} className={cls} style={{ ...look, borderRadius: "var(--site-btn-radius)" }}>
          {inner}
        </MaybeLink>
      ) : (
        <span data-site-btn={variant} className={cls} style={{ ...look, borderRadius: "var(--site-btn-radius)" }} title={`Link: ${node.props.href}`}>
          {inner}
        </span>
      )
    }
    case "icon": {
      const Icon = ICONS[node.props.name] ?? Check
      // Cor própria (ex.: sobre a cor da marca ou foto escura); senão, a cor da marca.
      const tint = node.style?.base.color ? `var(--site-${node.style.base.color})` : "var(--site-primary)"
      return (
        <span className="inline-flex size-12 shrink-0 items-center justify-center" style={{ background: `color-mix(in srgb, ${tint} 12%, transparent)`, color: tint, borderRadius: "var(--site-btn-radius)" }}>
          <Icon aria-hidden className="size-[22px]" strokeWidth={1.75} />
        </span>
      )
    }
    case "list": {
      const Tag = node.props.ordered ? "ol" : "ul"
      if (node.props.icon && !node.props.ordered) {
        const Icon = ICONS[node.props.icon] ?? Check
        return (
          <ul className="grid gap-3" style={css}>
            {node.props.items.map((item, i) => (
              <li key={i} className="flex items-start gap-3">
                <Icon aria-hidden className="mt-1 size-4 shrink-0" style={{ color: "var(--site-primary)" }} />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )
      }
      return (
        <Tag className={cn("grid gap-1 pl-5", node.props.ordered ? "list-decimal" : "list-disc")} style={css}>
          {node.props.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </Tag>
      )
    }
    case "header":
      return <SiteHeader node={node} ctx={ctx} className={className} css={css} />
    case "footer":
      return <SiteFooter node={node} ctx={ctx} className={className} css={css} />
    case "form":
      return (
        <div className={cn("grid gap-3", className)} style={css} aria-label="Formulário de contato (pré-visualização)" role="group">
          {node.props.fields.map((f) => (
            <div key={f} className="h-10 border px-3 text-sm leading-10" style={{ borderColor: "var(--site-border)", color: "var(--site-mutedText)", background: "var(--site-background)", borderRadius: "var(--site-btn-radius)" }}>
              {{ name: "Nome", email: "E-mail", phone: "Telefone", message: "Mensagem", company: "Empresa" }[f]}
            </div>
          ))}
          <span className="w-fit px-5 py-2.5 text-sm font-semibold" style={{ background: "var(--site-primary)", color: "var(--site-onPrimary)", borderRadius: "var(--site-btn-radius)" }}>
            {node.props.submitLabel}
          </span>
          {mode.interactive ? (
            <p className="text-xs" style={{ color: "var(--site-mutedText)" }}>
              O formulário funciona no site publicado. Por enquanto, use os contatos ao lado.
            </p>
          ) : null}
        </div>
      )
    case "gallery": {
      const photo = (img: (typeof node.props.images)[number]) =>
        img.source.kind !== "placeholder" ? (
          <StockPhoto photo={img.source} alt={img.alt} fill />
        ) : (
          <Placeholder description={img.source.kind === "placeholder" ? img.source.description : img.alt} fill />
        )
      if (node.props.layout === "masonry") {
        // Colunas com alturas alternadas (retrato, quadrada, paisagem).
        const ratios = ["aspect-[3/4]", "aspect-square", "aspect-[4/3]"]
        return (
          <div className="columns-2 gap-3 @3xl:columns-3 @3xl:gap-4" {...anim(node)}>
            {node.props.images.map((img, i) => (
              <div key={i} className={cn("mb-3 break-inside-avoid @3xl:mb-4", ratios[i % ratios.length])}>
                {photo(img)}
              </div>
            ))}
          </div>
        )
      }
      if (node.props.layout === "carousel") {
        return (
          <div {...anim(node)}>
            <SiteCarousel controls={ctx.mode.interactive} label="Galeria de fotos" slide="wide" items={node.props.images.map((img, i) => <div key={i} className="aspect-[16/10]">{photo(img)}</div>)} />
          </div>
        )
      }
      if (node.props.layout === "marquee") {
        return (
          <div className="-mx-5 @md:-mx-8" {...anim(node)}>
            <SiteMarqueeMedia items={node.props.images.map((img, i) => <div key={i} className="aspect-[3/4] w-56 shrink-0 @3xl:w-80">{photo(img)}</div>)} />
          </div>
        )
      }
      if (node.props.layout === "strip") {
        return (
          <div className="-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-3 @md:-mx-8 @md:px-8 @3xl:gap-4" {...anim(node)} tabIndex={mode.interactive ? 0 : undefined} aria-label="Galeria de fotos (role para o lado)">
            {node.props.images.map((img, i) => (
              <div key={i} className="aspect-[3/4] w-[72%] shrink-0 snap-start @md:w-[42%] @3xl:w-[28%]">
                {photo(img)}
              </div>
            ))}
          </div>
        )
      }
      return (
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-3 @3xl:gap-4" {...anim(node)}>
          {node.props.images.map((img, i) => {
            const feature = i === 0 && node.props.images.length >= 4
            return (
              <div key={i} className={cn(feature ? "col-span-2 row-span-2 aspect-square @3xl:aspect-auto" : "aspect-square")}>
                {photo(img)}
              </div>
            )
          })}
        </div>
      )
    }
    case "accordion":
      return (
        <div className={cn("grid", className)} style={css} {...anim(node)}>
          {node.props.items.map((item, i) => (
            <details key={i} open={i === 0} className="group border-b py-5" style={{ borderColor: "color-mix(in srgb, currentColor 16%, transparent)" }}>
              <summary className="flex cursor-pointer list-none items-start justify-between gap-6 text-lg font-semibold [&::-webkit-details-marker]:hidden" style={{ fontFamily: "var(--site-font-heading)" }}>
                <span>{item.question}</span>
                <Plus aria-hidden className="mt-1 size-5 shrink-0 transition-transform duration-300 group-open:rotate-45" style={{ color: css.color === "var(--site-onPrimary)" ? "var(--site-onPrimary)" : "var(--site-primary)" }} />
              </summary>
              <p className="pt-3 pr-10 leading-relaxed" style={{ color: css.color === "var(--site-onPrimary)" ? "var(--site-onPrimary)" : "var(--site-mutedText)" }}>
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      )
    case "marquee":
      return (
        <div className={className} style={css} {...anim(node)}>
          <SiteMarquee items={node.props.items} look={node.props.look} speed={node.props.speed} separator={node.props.separator} reverse={node.props.reverse} />
        </div>
      )
    case "divider":
      return <hr className="w-full border-0 border-t" style={{ borderColor: "color-mix(in srgb, currentColor 14%, transparent)" }} />
  }
}

/** Indica se o documento usa fotos/vídeos do banco licenciado (para o crédito ao Pexels). */
/** Bancos de fotos/vídeos usados no site (para o crédito no rodapé). */
function stockProviders(nodes: (SiteNode | null)[]): StockImage["provider"][] {
  const found = new Set<StockImage["provider"]>()
  const add = (p: { kind: string } | undefined) => {
    if (p?.kind === "stock") found.add((p as StockImage).provider)
  }
  for (const n of nodes) {
    if (!n) continue
    walk(n, (x) => {
      if (x.type === "image") add(x.props.source)
      else if (x.type === "gallery") x.props.images.forEach((i) => add(i.source))
      else if (x.type === "section") {
        add(x.props.backdrop?.image)
        const v = x.props.backdrop?.video
        if (v && v.provider !== "youtube") found.add(v.provider)
      }
    })
  }
  return [...found]
}

export function themeVars(colors: Palette): React.CSSProperties {
  return Object.fromEntries(Object.entries(colors).map(([k, v]) => [`--site-${k}`, v])) as React.CSSProperties
}

const STOCK_HOME: Record<StockImage["provider"], string> = {
  pexels: "https://www.pexels.com",
  unsplash: "https://unsplash.com/?utm_source=leadstudio&utm_medium=referral",
  pixabay: "https://pixabay.com",
}

/** Nome e logotipo do cabeçalho para a tela de carregamento. */
function loaderBrand(header: SiteNode | null): LoaderBrand {
  if (header?.type !== "header") return { name: "" }
  const logo = header.props.logo
  return { name: header.props.brand, ...(logo ? { image: { src: assetUrl(logo.path), width: logo.width, height: logo.height } } : {}) }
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
  // Abertura com foto e camada escura no topo: a foto começa atrás do cabeçalho.
  const first = root.children?.[0]
  const overlayHeader = Boolean(
    mode.interactive && header && first?.type === "section" && first.props.label === "hero" && first.props.backdrop?.overlay === "dark",
  )
  const glass = theme.look?.glass === "liquid"
  const showcaseHero = first?.type === "section" && first.props.source?.variant === "showcase"
  const ctx: Ctx = { mode, scale: theme.typography.scale, layout: theme.layout ?? LAYOUT_DEFAULTS, radius: theme.radius, overlayHeader, glass }
  const loader = mode.interactive && !mode.editor && theme.loader?.enabled ? theme.loader : null
  const heroVideo = Boolean(first?.type === "section" && first.props.backdrop?.video && !mode.disableHeroVideo)
  const vars = {
    ...themeVars(theme.colors),
    "--site-font-heading": fontStack(theme.typography.heading),
    "--site-font-body": fontStack(theme.typography.body),
    "--site-radius": CARD_RADIUS[theme.radius],
    "--site-btn-radius": theme.buttons ? BUTTON_SHAPE[theme.buttons.shape] : BUTTON_RADIUS[theme.radius],
  } as React.CSSProperties
  const stock = stockProviders([header, root, footer])
  // Menu flutuante: a abertura começa por trás da pílula (sem faixa vazia acima dela).
  const floating = header?.type === "header" && header.props.variant === "floating" && !overlayHeader
  return (
    <div
      {...themeAttrs(theme)}
      // Efeitos de rolagem (view timeline) só no site de verdade: nas miniaturas e no editor
      // a referência seria o painel com rolagem e o conteúdo ficaria invisível.
      data-scroll={mode.interactive ? theme.look?.scroll : undefined}
      data-hero={showcaseHero ? "showcase" : undefined}
      className={cn("@container break-words antialiased", mode.interactive ? "min-h-dvh overflow-x-clip" : "overflow-clip rounded-lg border border-border")}
      style={{ ...vars, background: "var(--site-background)", color: "var(--site-text)", fontFamily: "var(--site-font-body)" }}
    >
      {loader ? <SiteLoader loader={loader} brand={loaderBrand(header)} waitVideo={heroVideo} /> : null}
      {glass ? <GlassFilter /> : null}
      {mode.reduceMotion ? null : <SiteMotion />}
      {mode.interactive && theme.look?.progress === "bar" ? <div aria-hidden className="site-progress" /> : null}
      {mode.interactive ? <SiteAnchors /> : null}
      {overlayHeader ? <SiteHeaderOverlay /> : null}
      {header ? (
        mode.interactive ? (
          overlayHeader ? (
            <header data-overlay data-top className="group/hdr sticky top-0 z-40 -mb-[var(--site-header-h,4rem)] @3xl:-mb-[var(--site-header-h,5rem)]">
              <Node node={header} ctx={ctx} />
            </header>
          ) : (
            <header className={cn("sticky top-0 z-40", floating && "site-header-floating")}>
              <Node node={header} ctx={ctx} />
            </header>
          )
        ) : floating ? (
          <div className="site-header-floating relative z-40">
            <Node node={header} ctx={ctx} />
          </div>
        ) : (
          <Node node={header} ctx={ctx} />
        )
      ) : null}
      {mode.interactive ? (
        <main>
          <Node node={root} ctx={ctx} />
        </main>
      ) : (
        <Node node={root} ctx={ctx} />
      )}
      {footer ? mode.interactive ? <footer><Node node={footer} ctx={ctx} /></footer> : <Node node={footer} ctx={ctx} /> : null}
      {stock.length > 0 ? (
        <p
          className="px-5 pb-6 text-center text-[11px] @md:px-8"
          style={footer?.style?.base.background === "text"
            ? { background: "var(--site-text)", color: "color-mix(in srgb, var(--site-background) 60%, transparent)" }
            : { background: "var(--site-surface)", color: "var(--site-mutedText)" }}
        >
          Fotos:{" "}
          {stock.map((p, i) => (
            <span key={p}>
              {i > 0 ? ", " : ""}
              {mode.interactive ? (
                <a href={STOCK_HOME[p]} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                  {STOCK_PROVIDER_LABEL[p]}
                </a>
              ) : (
                STOCK_PROVIDER_LABEL[p]
              )}
            </span>
          ))}{" "}
          (licença gratuita; autores creditados em cada imagem).
        </p>
      ) : null}
    </div>
  )
}

export function fontLabel(id: keyof typeof FONT_CATALOG): string {
  return FONT_CATALOG[id].label
}
