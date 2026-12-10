import type { SiteDocument } from "./document"
import type { MediaLibrary, Photo } from "./media"
import type { IconName, ImageSource, SiteNode, Style } from "./node"
import {
  isSectionVariant,
  SECTION_ANCHORS,
  SECTION_CONTENT_SCHEMAS,
  SECTION_VARIANTS,
  type CatalogItem,
  type CtaTarget,
  type FeatureItem,
  type SectionContent,
  type SectionKind,
  type SectionOptions,
  type SectionSource,
} from "./section-content"
import { relativeLuminance } from "./color"
import { catalogItemPath, catalogItemSlugs, catalogOrderHref, catalogPriceLabel, catalogSlugFromPath } from "./catalog"
import { LAYOUT_DEFAULTS, type Layout, type Palette, type Theme } from "./tokens"

export * from "./section-content"

/**
 * Seções pré-definidas: o conteúdo de cada uma é um objeto PLANO (adequado a
 * saída estruturada de LLM e aos formulários do editor) e o layout é montado
 * de forma determinística aqui, conforme o modelo (variante) escolhido. Cada
 * seção guarda a própria origem (`props.source`) para o editor remontá-la ao
 * editar o texto, trocar o modelo, as fotos ou o tema.
 *
 * Regra de veracidade: nenhuma seção exibe fatos que não vieram dos dados do
 * lead (avaliação, contato, endereço) — números, depoimentos e prêmios não
 * existem no catálogo.
 */

export interface ComposeContext {
  business: SiteDocument["business"]
  /** Avaliação real do Google (dados do lead), exibida apenas se presente. */
  rating?: { value: number; count: number } | undefined
  /** Caminhos das páginas do site, para links internos. */
  paths: ReadonlySet<string>
  newId: () => string
  /** Layout escolhido na identidade visual (padrão: LAYOUT_DEFAULTS). */
  layout?: Layout | undefined
  spacing?: Theme["spacing"] | undefined
  shadows?: Theme["shadows"] | undefined
  /** Fotos e vídeo de banco licenciado já resolvidos; sem eles, as imagens ficam como placeholder. */
  media?: MediaLibrary | undefined
}

export function defaultIdFactory(prefix = "n"): () => string {
  return () => `${prefix}${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`
}

function digits(phone: string | undefined): string | null {
  const d = phone?.replace(/\D/g, "") ?? ""
  if (d.length < 10) return null
  return d.startsWith("55") ? d : `55${d}`
}

/** Converte o destino semântico de um CTA em link seguro. */
export function resolveCta(target: CtaTarget, ctx: ComposeContext): string {
  const phone = digits(ctx.business.phone)
  switch (target) {
    case "whatsapp":
      if (phone) return `https://wa.me/${phone}`
      break
    case "phone":
      if (phone) return `tel:+${phone}`
      break
    case "services":
      return ctx.paths.has("/servicos") ? "/servicos" : "#servicos"
    case "contact":
      break
  }
  return ctx.paths.has("/contato") ? "/contato" : "#contato"
}

const n = <T extends SiteNode["type"]>(
  ctx: ComposeContext,
  type: T,
  props: Extract<SiteNode, { type: T }>["props"],
  extra: Partial<Omit<Extract<SiteNode, { type: T }>, "id" | "type" | "props">> = {},
): SiteNode => ({ id: ctx.newId(), type, props, ...extra }) as SiteNode

type Tone = "base" | "inverse"
type Bg = "background" | "surface" | "primary"

const heading = (ctx: ComposeContext, level: 1 | 2 | 3, value: string, align: "left" | "center" = "left", tone: Tone = "base") =>
  n(ctx, "heading", { level, text: value }, { style: { base: { textAlign: align, color: tone === "inverse" ? "onPrimary" : "text" } } })
const paragraph = (ctx: ComposeContext, value: string, muted = true, align: "left" | "center" = "left", tone: Tone = "base") =>
  n(ctx, "text", { content: [{ text: value }] }, {
    style: { base: { color: tone === "inverse" ? "onPrimary" : muted ? "mutedText" : "text", textAlign: align } },
  })
/** Rótulo curto acima do título (ex.: "Serviços"). */
const eyebrow = (ctx: ComposeContext, value: string, align: "left" | "center" = "left", tone: Tone = "base") =>
  n(ctx, "text", { content: [{ text: value }], variant: "eyebrow" }, {
    style: { base: { color: tone === "inverse" ? "onPrimary" : "primary", textAlign: align } },
  })

/** Rótulo de cada tipo de seção, usado como eyebrow. */
const SECTION_EYEBROW: Partial<Record<SectionKind, string>> = {
  about: "Sobre",
  services: "Serviços",
  benefits: "Diferenciais",
  gallery: "Galeria",
  faq: "Dúvidas frequentes",
  contact: "Contato",
  catalog: "Produtos e serviços",
}

/**
 * Abertura editorial da seção: eyebrow + título à esquerda e introdução à
 * direita em telas largas; empilhado no celular.
 */
function sectionIntro(ctx: ComposeContext, kind: SectionKind, title: SiteNode, intro: string | undefined, tone: Tone = "base"): SiteNode {
  const left = n(ctx, "stack", {}, {
    style: { base: { direction: "column", gap: "3" } },
    children: [eyebrow(ctx, SECTION_EYEBROW[kind] ?? "", "left", tone), title],
  })
  if (!intro) return n(ctx, "stack", {}, { style: { base: { direction: "column" } }, animation: { kind: "slide-up", delayMs: 0 }, children: [left] })
  return n(ctx, "grid", {}, {
    style: { base: { columns: 1, gap: "4", align: "end" }, lg: { columns: 2 } },
    animation: { kind: "slide-up", delayMs: 0 },
    children: [left, n(ctx, "text", { content: [{ text: intro }], variant: "lead" }, { style: { base: { color: tone === "inverse" ? "onPrimary" : "mutedText" } } })],
  })
}

/** Foto real (banco ou enviada) para a descrição, quando houver. */
const photoFor = (ctx: ComposeContext, description: string): Photo | undefined => ctx.media?.images[description]
const photoKey = (p: Photo): string => (p.kind === "stock" ? p.url : p.path)

const sourceFor = (ctx: ComposeContext, description: string): ImageSource =>
  photoFor(ctx, description) ?? { kind: "placeholder", description }

const placeholderImage = (ctx: ComposeContext, description: string, ratio: "4:3" | "16:9" | "1:1" | "3:2" | "3:4", priority = false) =>
  n(ctx, "image", { source: sourceFor(ctx, description), alt: description, aspectRatio: ratio, ...(priority ? { priority: true } : {}) }, {
    style: { base: { radius: "lg", ...(ctx.shadows && ctx.shadows !== "none" ? { shadow: ctx.shadows } : {}) } },
    ...(priority ? {} : { animation: { kind: "scale" as const, delayMs: 0 } }),
  })

/** Revelação ao rolar: atraso escalonado para itens em sequência. */
const stagger = (i: number) => ({ kind: "slide-up" as const, delayMs: Math.min(i, 8) * 90 })

const layoutOf = (ctx: ComposeContext): Layout => ctx.layout ?? LAYOUT_DEFAULTS

/** Fundo da seção conforme o ritmo escolhido; `preferred` é o fundo no ritmo alternado. */
function backgroundFor(ctx: ComposeContext, kind: SectionKind, preferred: Bg): Bg {
  if (kind === "cta") return "primary"
  const rhythm = layoutOf(ctx).rhythm
  if (rhythm === "uniform") return "background"
  return preferred
}

const SECTION_PADDING: Record<NonNullable<ComposeContext["spacing"]>, { base: "12" | "16" | "24"; md: "16" | "24"; gap: "6" | "8" | "12" }> = {
  compact: { base: "12", md: "16", gap: "6" },
  normal: { base: "16", md: "24", gap: "8" },
  relaxed: { base: "24", md: "24", gap: "12" },
}

function section(ctx: ComposeContext, kind: SectionKind, children: SiteNode[], background: Bg = "background", backdrop?: SiteBackdrop) {
  const pad = SECTION_PADDING[ctx.spacing ?? "normal"]
  // Seções com foto de fundo ganham mais respiro para a foto aparecer.
  const tall = backdrop !== undefined && kind !== "cta"
  return n(ctx, "section", { anchor: SECTION_ANCHORS[kind], label: kind, ...(backdrop ? { backdrop } : {}) }, {
    // Sobre a cor da marca, o texto herdado (ex.: botões só com contorno) usa a cor de contraste.
    style: { base: { paddingY: tall ? "24" : pad.base, paddingX: "4", background, ...(background === "primary" ? { color: "onPrimary" as const } : {}) }, md: { paddingY: tall ? "24" : pad.md } },
    children: [n(ctx, "container", {}, { style: { base: { maxWidth: "xl", gap: pad.gap } }, children })],
  })
}

type SiteBackdrop = NonNullable<Extract<SiteNode, { type: "section" }>["props"]["backdrop"]>

/** Estilo do card conforme o layout; `on` é o fundo da seção em que ele está. */
function cardStyle(ctx: ComposeContext, on: Bg): { style: Style; tone: Tone } {
  const cards = layoutOf(ctx).cards
  const contrast: Bg = on === "surface" ? "background" : "surface"
  const shadow = ctx.shadows === "strong" ? "strong" : "soft"
  const base: Style = { direction: "column", gap: "4", paddingX: "8", paddingY: "8", radius: "lg" }
  if (on === "primary") return { style: { ...base, background: "background" }, tone: "base" }
  switch (cards) {
    case "elevated":
      return { style: { ...base, background: contrast, shadow }, tone: "base" }
    case "flat":
      return { style: { ...base, background: contrast }, tone: "base" }
    case "filled":
      return { style: { ...base, background: "primary" }, tone: "inverse" }
    case "bordered":
      return { style: { ...base, background: contrast, border: true }, tone: "base" }
  }
}

/** Texto sobre a cor da marca usa onPrimary. */
const toneOn = (bg: Bg): Tone => (bg === "primary" ? "inverse" : "base")

/** Ícone; sobre a cor da marca usa a cor do texto claro para não sumir. */
const iconOn = (ctx: ComposeContext, name: string, tone: Tone) =>
  n(ctx, "icon", { name: name as IconName }, tone === "inverse" ? { style: { base: { color: "onPrimary" } } } : {})

function features(ctx: ComposeContext, items: FeatureItem[], on: Bg, variant: string): SiteNode {
  const tone = toneOn(on)
  const muted = tone === "inverse" ? "onPrimary" : "mutedText"
  if (variant === "list") {
    return n(ctx, "grid", {}, {
      style: { base: { columns: 1, gap: "8" }, md: { columns: 2 } },
      children: items.map((item, i) =>
        n(ctx, "stack", {}, {
          style: { base: { direction: "row", gap: "4", align: "start" } },
          animation: stagger(i),
          children: [
            iconOn(ctx, item.icon, tone),
            n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "2" } }, children: [heading(ctx, 3, item.title, "left", tone), paragraph(ctx, item.description, true, "left", tone)] }),
          ],
        }),
      ),
    })
  }
  if (variant === "split") {
    return n(ctx, "stack", {}, {
      style: { base: { direction: "column", gap: "6" } },
      children: items.flatMap((item, i) => [
        ...(i > 0 ? [n(ctx, "divider", {})] : []),
        n(ctx, "stack", {}, {
          style: { base: { direction: "row", gap: "4", align: "start" } },
          animation: stagger(i),
          children: [
            iconOn(ctx, item.icon, tone),
            n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "2" } }, children: [heading(ctx, 3, item.title, "left", tone), paragraph(ctx, item.description, true, "left", tone)] }),
          ],
        }),
      ]),
    })
  }
  if (variant === "steps") {
    return n(ctx, "grid", {}, {
      style: { base: { columns: 1, gap: "8" }, md: { columns: 2 }, lg: { columns: Math.min(items.length, 4) } },
      children: items.map((item, i) =>
        n(ctx, "stack", {}, {
          style: { base: { direction: "column", gap: "4" } },
          animation: stagger(i),
          children: [
            // Marcador da etapa ligado por uma linha à próxima.
            n(ctx, "stack", {}, {
              style: { base: { direction: "row", gap: "3", align: "center" } },
              children: [
                n(ctx, "stack", {}, {
                  style: { base: { direction: "row", background: tone === "inverse" ? "background" : "primary", radius: "full", paddingX: "4", paddingY: "2" } },
                  children: [n(ctx, "text", { content: [{ text: String(i + 1).padStart(2, "0") }], variant: "label" }, { style: { base: { color: tone === "inverse" ? "primary" : "onPrimary" } } })],
                }),
                n(ctx, "divider", {}),
              ],
            }),
            heading(ctx, 3, item.title, "left", tone),
            paragraph(ctx, item.description, true, "left", tone),
          ],
        }),
      ),
    })
  }
  if (variant === "rows") {
    return n(ctx, "stack", {}, {
      style: { base: { direction: "column", gap: "6", maxWidth: "lg" } },
      children: items.flatMap((item, i) => [
        ...(i > 0 ? [n(ctx, "divider", {})] : []),
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "3" }, md: { columns: 3 } },
          animation: stagger(i),
          children: [
            n(ctx, "stack", {}, { style: { base: { direction: "row", gap: "3", align: "center" } }, children: [iconOn(ctx, item.icon, tone), heading(ctx, 3, item.title, "left", tone)] }),
            n(ctx, "stack", {}, { style: { base: { direction: "column" } }, children: [paragraph(ctx, item.description, true, "left", tone)] }),
          ],
        }),
      ]),
    })
  }
  if (variant === "numbered") {
    return n(ctx, "grid", {}, {
      style: { base: { columns: 1, gap: "8" }, md: { columns: 2 }, lg: { columns: items.length % 3 === 0 ? 3 : 2 } },
      children: items.map((item, i) =>
        n(ctx, "stack", {}, {
          style: { base: { direction: "column", gap: "3" } },
          animation: stagger(i),
          children: [
            n(ctx, "divider", {}),
            n(ctx, "text", { content: [{ text: String(i + 1).padStart(2, "0") }], variant: "stat" }, { style: { base: { color: tone === "inverse" ? "onPrimary" : "primary" } } }),
            heading(ctx, 3, item.title, "left", tone),
            n(ctx, "text", { content: [{ text: item.description }] }, { style: { base: { color: muted } } }),
          ],
        }),
      ),
    })
  }
  const columns = items.length % 3 === 0 ? 3 : items.length === 4 || items.length === 8 ? 4 : 2
  if (variant === "centered") {
    return n(ctx, "grid", {}, {
      style: { base: { columns: 1, gap: "12" }, md: { columns: 2 }, lg: { columns } },
      children: items.map((item, i) =>
        n(ctx, "stack", {}, {
          style: { base: { direction: "column", gap: "3", align: "center", textAlign: "center" } },
          animation: stagger(i),
          children: [
            iconOn(ctx, item.icon, tone),
            heading(ctx, 3, item.title, "center", tone),
            paragraph(ctx, item.description, true, "center", tone),
          ],
        }),
      ),
    })
  }
  const card = cardStyle(ctx, on)
  if (variant === "stacked") {
    // Cards grandes que ficam presos no topo e se empilham ao rolar.
    return n(ctx, "grid", { layout: "stack" }, {
      style: { base: { columns: 1, gap: "6" } },
      children: items.map((item, i) =>
        n(ctx, "stack", {}, {
          style: { base: { ...card.style, paddingX: "8", paddingY: "12", gap: "6" }, md: { direction: "row", align: "center", gap: "12" } },
          children: [
            n(ctx, "text", { content: [{ text: String(i + 1).padStart(2, "0") }], variant: "stat" }, { style: { base: { color: card.tone === "inverse" ? "onPrimary" : "primary" } } }),
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "3" } },
              children: [
                n(ctx, "stack", {}, { style: { base: { direction: "row", gap: "3", align: "center" } }, children: [iconOn(ctx, item.icon, card.tone), heading(ctx, 3, item.title, "left", card.tone)] }),
                paragraph(ctx, item.description, true, "left", card.tone),
              ],
            }),
          ],
        }),
      ),
    })
  }
  const cards = items.map((item, i) =>
      n(ctx, "stack", {}, {
        style: { base: card.style },
        animation: stagger(i),
        children: [
          n(ctx, "stack", {}, {
            style: { base: { direction: "row", justify: "between", align: "start" } },
            children: [
              iconOn(ctx, item.icon, card.tone),
              n(ctx, "text", { content: [{ text: String(i + 1).padStart(2, "0") }], variant: "label" }, { style: { base: { color: card.tone === "inverse" ? "onPrimary" : "mutedText" } } }),
            ],
          }),
          heading(ctx, 3, item.title, "left", card.tone),
          paragraph(ctx, item.description, true, "left", card.tone),
        ],
      }),
  )
  if (variant === "carousel") {
    return n(ctx, "grid", { layout: "carousel" }, { style: { base: { columns: 1, gap: "4" } }, animation: { kind: "fade", delayMs: 100 }, children: cards })
  }
  if (variant === "sticky") {
    return n(ctx, "grid", {}, { style: { base: { columns: 1, gap: "4" } }, children: cards })
  }
  return n(ctx, "grid", {}, {
    style: { base: { columns: 1, gap: "4" }, md: { columns: 2 }, lg: { columns } },
    children: cards,
  })
}

/** Botão de pedido do item: WhatsApp com mensagem pronta, ou a área de contato sem telefone. */
function orderButton(ctx: ComposeContext, item: CatalogItem, label: string, variant: "primary" | "secondary" | "outline"): SiteNode {
  const phone = digits(ctx.business.phone)
  const href = phone ? catalogOrderHref(phone, item) : resolveCta("contact", ctx)
  return n(ctx, "button", { label: (label.trim() || (phone ? "Pedir pelo WhatsApp" : "Fale conosco")).slice(0, 60), href, variant })
}

/** Cards (ou linhas) do catálogo: foto, categoria, nome, resumo, preço e botões. */
function catalogCards(ctx: ComposeContext, c: SectionContent<"catalog">, on: Bg, variant: string, only?: readonly number[]): SiteNode {
  const allSlugs = catalogItemSlugs(c.items ?? [])
  const all = c.items ?? []
  const picked = only ?? all.map((_, i) => i)
  const slugs = picked.map((i) => allSlugs[i] ?? "item")
  const items = picked.map((i) => all[i]).filter((it): it is CatalogItem => it !== undefined)
  const card = cardStyle(ctx, on)
  const muted = card.tone === "inverse" ? "onPrimary" : "mutedText"
  const strong = card.tone === "inverse" ? "onPrimary" : "text"
  const price = (item: CatalogItem) =>
    n(ctx, "text", { content: [{ text: catalogPriceLabel(item) }] }, { style: { base: { color: item.price.trim() ? strong : muted, fontWeight: "bold" } } })
  const category = (item: CatalogItem) =>
    item.category.trim() ? [n(ctx, "text", { content: [{ text: item.category.trim() }], variant: "label" }, { style: { base: { color: muted } } })] : []
  const details = (slug: string) => n(ctx, "button", { label: "Ver detalhes", href: catalogItemPath(slug), variant: "outline" })

  if (variant === "list") {
    return n(ctx, "stack", {}, {
      style: { base: { direction: "column", gap: "6" } },
      children: items.flatMap((item, i) => [
        ...(i > 0 ? [n(ctx, "divider", {})] : []),
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "4", align: "center" }, md: { columns: 3 } },
          animation: stagger(i),
          children: [
            placeholderImage(ctx, item.imageDescription, "4:3"),
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "2" } },
              children: [...category(item), heading(ctx, 3, item.name), paragraph(ctx, item.summary)],
            }),
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "3", align: "start" }, md: { align: "end" } },
              children: [
                price(item),
                n(ctx, "stack", {}, {
                  style: { base: { direction: "row", gap: "3", wrap: true, justify: "start" }, md: { justify: "end" } },
                  children: [details(slugs[i] ?? "item"), orderButton(ctx, item, c.orderLabel, "primary")],
                }),
              ],
            }),
          ],
        }),
      ]),
    })
  }

  const cards = items.map((item, i) =>
    n(ctx, "stack", {}, {
      style: { base: { ...card.style, gap: "3", paddingX: "6", paddingY: "6" } },
      animation: stagger(i),
      children: [
        placeholderImage(ctx, item.imageDescription, "4:3"),
        ...category(item),
        heading(ctx, 3, item.name, "left", card.tone),
        paragraph(ctx, item.summary, true, "left", card.tone),
        price(item),
        n(ctx, "stack", {}, {
          style: { base: { direction: "row", gap: "4", wrap: true, align: "center" } },
          children: [
            orderButton(ctx, item, c.orderLabel, card.tone === "inverse" ? "secondary" : "primary"),
            n(ctx, "text", { content: [{ text: "Ver detalhes →", href: catalogItemPath(slugs[i] ?? "item") }] }, { style: { base: { color: strong, fontWeight: "medium" } } }),
          ],
        }),
      ],
    }),
  )
  if (variant === "carousel") {
    return n(ctx, "grid", { layout: "carousel" }, { style: { base: { columns: 1, gap: "4" } }, animation: { kind: "fade", delayMs: 100 }, children: cards })
  }
  return n(ctx, "grid", {}, { style: { base: { columns: 1, gap: "6" }, md: { columns: 2 }, lg: { columns: 3 } }, children: cards })
}

/** Abertura de seção centralizada (modelos "centralizado"/"coluna única"). */
function centeredIntro(ctx: ComposeContext, kind: SectionKind, title: string, intro: string | undefined, level1: boolean, tone: Tone = "base"): SiteNode {
  return n(ctx, "stack", {}, {
    style: { base: { direction: "column", gap: "3", align: "center", maxWidth: "lg", textAlign: "center" } },
    animation: { kind: "slide-up", delayMs: 0 },
    children: [
      eyebrow(ctx, SECTION_EYEBROW[kind] ?? "", "center", tone),
      heading(ctx, level1 ? 1 : 2, title, "center", tone),
      ...(intro ? [n(ctx, "text", { content: [{ text: intro }], variant: "lead" }, { style: { base: { color: tone === "inverse" ? "onPrimary" : "mutedText", textAlign: "center" } } })] : []),
    ],
  })
}

/** Modelo padrão de cada tipo, a partir do layout do tema. */
export function defaultVariant(kind: SectionKind, layout: Layout = LAYOUT_DEFAULTS): string {
  if (kind === "hero") return layout.hero
  if (kind === "about") return layout.about
  if (kind === "services" || kind === "benefits") return layout.features
  return SECTION_VARIANTS[kind][0].id
}

/** Fotos/vídeo do contexto que esta seção usa (guardados na origem para remontar). */
function mediaFor(kind: SectionKind, content: SectionContent<SectionKind>, ctx: ComposeContext): MediaLibrary | undefined {
  const lib = ctx.media
  if (!lib) return undefined
  const descriptions =
    kind === "hero"
      ? [(content as SectionContent<"hero">).imageDescription, ...((content as SectionContent<"hero">).slides ?? [])]
      : kind === "about"
        ? [(content as SectionContent<"about">).imageDescription]
        : kind === "gallery"
          ? (content as SectionContent<"gallery">).images.map((i) => i.description)
          : kind === "catalog"
            ? ((content as SectionContent<"catalog">).items ?? []).map((i) => i.imageDescription)
            : []
  const images: Record<string, Photo> = {}
  for (const d of descriptions) {
    const photo = lib.images[d]
    if (photo) images[d] = photo
  }
  const heroVideo = kind === "hero" ? lib.heroVideo : undefined
  const ctaImage = kind === "cta" ? lib.ctaImage : undefined
  if (Object.keys(images).length === 0 && !heroVideo && !ctaImage) return undefined
  return { images, ...(heroVideo ? { heroVideo } : {}), ...(ctaImage ? { ctaImage } : {}) }
}

export interface ComposeSectionOptions {
  /** Modelo visual (padrão: o do tema, ver `defaultVariant`). */
  variant?: string | undefined
  /** Fundo, respiro e visibilidade por tela. */
  options?: SectionOptions | undefined
}

/**
 * Monta a seção `kind` com o conteúdo informado. `level1` indica se o título
 * da seção é o H1 da página (somente uma por página). A seção guarda a origem
 * (tipo, modelo, conteúdo, fotos e ajustes) em `props.source`.
 */
export function composeSection<K extends SectionKind>(
  kind: K,
  raw: SectionContent<K>,
  baseCtx: ComposeContext,
  level1 = false,
  opts: ComposeSectionOptions = {},
): SiteNode {
  const content = SECTION_CONTENT_SCHEMAS[kind].parse(raw) as SectionContent<SectionKind>
  const options = opts.options ?? {}
  const ctx: ComposeContext = { ...baseCtx, spacing: options.spacing ?? baseCtx.spacing }
  const variant = opts.variant && isSectionVariant(kind, opts.variant) ? opts.variant : defaultVariant(kind, layoutOf(ctx))
  const node = build(kind, content, ctx, level1, variant, options)
  const media = mediaFor(kind, content, ctx)
  const source: SectionSource = {
    kind,
    variant,
    content,
    ...(media ? { media } : {}),
    ...(kind === "hero" && ctx.rating ? { rating: ctx.rating } : {}),
    ...(Object.keys(options).length > 0 ? { options } : {}),
  }
  const props = { ...(node.props as Extract<SiteNode, { type: "section" }>["props"]), source }
  const style = node.style ? { ...node.style } : { base: {} }
  if (options.hideOnMobile) {
    style.base = { ...style.base, hidden: true }
    style.md = { ...style.md, hidden: true }
  }
  if (options.hideOnDesktop || options.hideOnMobile) {
    style.lg = { ...style.lg, hidden: Boolean(options.hideOnDesktop) }
  }
  return { ...node, props, style } as SiteNode
}

function build(kind: SectionKind, content: SectionContent<SectionKind>, ctx: ComposeContext, level1: boolean, variant: string, options: SectionOptions): SiteNode {
  const layout = layoutOf(ctx)
  const h = (value: string, align: "left" | "center" = "left", tone: Tone = "base") => heading(ctx, level1 ? 1 : 2, value, align, tone)
  const bgFor = (preferred: Bg): Bg => options.background ?? backgroundFor(ctx, kind, preferred)

  switch (kind) {
    case "hero": {
      const c = content as SectionContent<"hero">
      const photo = photoFor(ctx, c.imageDescription)
      const video = ctx.media?.heroVideo
      const preferred: Bg = layout.rhythm === "contrast" ? "primary" : "background"
      // Foto/vídeo de fundo com camada escura: texto claro (o renderer ajusta os tons base).
      const showcase = variant === "showcase"
      const slider = variant === "slider"
      const onMedia = variant === "immersive" || variant === "background-center" || variant === "video" || showcase || slider
      const overlap = variant === "overlap"
      const panel = variant === "panel"
      const banner = variant === "banner"
      const minimal = variant === "minimal"
      const filled = !onMedia && !overlap && (banner || panel || (options.background ?? preferred) === "primary")
      const centered = banner || variant === "centered" || variant === "background-center" || slider
      const align = centered ? "center" : "left"
      const primaryHref = resolveCta(c.primaryCta.target, ctx)
      const contactHref = resolveCta("contact", ctx)
      const textCol: SiteNode[] = [
        ...(c.eyebrow && !showcase ? [n(ctx, "text", { content: [{ text: c.eyebrow }], variant: "eyebrow" }, { style: { base: { color: filled ? "onPrimary" : onMedia ? "text" : "primary", textAlign: align } } })] : []),
        n(ctx, "heading", { level: level1 ? 1 : 2, text: c.headline }, {
          style: { base: { fontSize: overlap || panel ? "4xl" : "5xl", color: filled ? "onPrimary" : "text", textAlign: align } },
        }),
        n(ctx, "text", { content: [{ text: c.subheadline }], variant: "lead" }, { style: { base: { color: filled ? "onPrimary" : "mutedText", textAlign: align } } }),
        n(ctx, "stack", {}, {
          style: { base: { direction: "row", gap: "3", wrap: true, align: "center", ...(centered ? { justify: "center" as const } : {}) } },
          children: [
            n(ctx, "button", { label: c.primaryCta.label, href: primaryHref, variant: filled ? "secondary" : "primary" }),
            ...(primaryHref !== contactHref && !showcase
              ? [n(ctx, "button", { label: "Ver contatos", href: contactHref, variant: "outline" }, filled ? { style: { base: { color: "onPrimary" } } } : {})]
              : []),
          ],
        }),
        ...(ctx.rating && !showcase
          ? [n(ctx, "text", { content: [{ text: `★ ${ctx.rating.value.toFixed(1).replace(".", ",")}`, bold: true }, { text: ` · ${String(ctx.rating.count)} avaliações no Google` }] },
              { style: { base: { color: filled ? "onPrimary" : "mutedText", fontSize: "sm", textAlign: align } } })]
          : []),
      ]
      const text = n(ctx, "stack", {}, {
        style: { base: { direction: "column", gap: "6", ...(centered ? { align: "center" as const, maxWidth: slider ? ("md" as const) : ("lg" as const) } : minimal ? { maxWidth: "lg" as const } : showcase ? { maxWidth: "xl" as const } : {}) } },
        animation: { kind: "slide-up", delayMs: 0 },
        children: textCol,
      })
      if (onMedia) {
        // "Foto de fundo" mantém o vídeo quando houver (sites gerados com vídeo); "centralizada" usa só a foto.
        const withVideo = variant === "video" || variant === "immersive" ? video : undefined
        // Carrossel: as fotos seguintes (sem repetir a principal).
        const slides = slider
          ? [...new Map((c.slides ?? []).flatMap((d) => { const p = photoFor(ctx, d); return p && photoKey(p) !== (photo ? photoKey(photo) : "") ? [[photoKey(p), p] as const] : [] })).values()].slice(0, 4)
          : []
        const backdrop: SiteBackdrop = {
          ...(photo ? { image: photo } : {}),
          ...(withVideo ? { video: withVideo } : {}),
          ...(photo && slides.length > 0 ? { slides } : {}),
          overlay: "dark",
        }
        // Texto à esquerda: limitado a meia tela; centralizado: coluna central.
        const body = centered || showcase ? text : n(ctx, "grid", {}, { style: { base: { columns: 1 }, lg: { columns: 2 } }, children: [text] })
        const node = section(ctx, kind, [body], "primary", backdrop)
        // Vídeo: texto ancorado na parte de baixo da tela, estilo cinema.
        return variant === "video" && node.style ? { ...node, style: { ...node.style, base: { ...node.style.base, align: "end" } } } : node
      }
      if (overlap) {
        const card = n(ctx, "stack", {}, {
          style: { base: { direction: "column", gap: "6", background: "background", radius: "lg", paddingX: "8", paddingY: "12", shadow: "strong" } },
          animation: { kind: "slide-up", delayMs: 0 },
          children: textCol,
        })
        return section(ctx, kind, [
          n(ctx, "grid", {}, { style: { base: { columns: 1 }, lg: { columns: 2 } }, children: [card] }),
        ], "background", { ...(photo ? { image: photo } : {}), overlay: "none" })
      }
      if (panel) {
        return section(ctx, kind, [
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "4", align: "stretch" }, lg: { columns: 2 } },
            children: [
              n(ctx, "stack", {}, {
                style: { base: { direction: "column", gap: "6", justify: "center", background: "primary", radius: "lg", paddingX: "8", paddingY: "16" } },
                animation: { kind: "slide-up", delayMs: 0 },
                children: textCol,
              }),
              placeholderImage(ctx, c.imageDescription, "4:3", true),
            ],
          }),
        ], options.background === "primary" ? "background" : (options.background ?? "background"))
      }
      const background: Bg = filled ? "primary" : "background"
      if (banner || minimal) return section(ctx, kind, [text], background)
      if (centered) return section(ctx, kind, [text, placeholderImage(ctx, c.imageDescription, "16:9", true)], background)
      const image = placeholderImage(ctx, c.imageDescription, "4:3", true)
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "12", align: "center" }, lg: { columns: 2 } },
          children: variant === "split-reverse" ? [image, text] : [text, image],
        }),
      ], background)
    }
    case "about": {
      const c = content as SectionContent<"about">
      const photo = photoFor(ctx, c.imageDescription)
      const onPhoto = variant === "background"
      const overlap = variant === "overlap"
      const bg = bgFor("surface")
      // Sobre a foto escurecida o texto usa os tons base (o renderer os deixa claros).
      const tone = onPhoto || overlap ? "base" : toneOn(bg)
      const lead = (p: string, align: "left" | "center" = "left") =>
        n(ctx, "text", { content: [{ text: p }], variant: "lead" }, { style: { base: { color: tone === "inverse" ? "onPrimary" : "text", textAlign: align } } })
      const paragraphs = (align: "left" | "center" = "left") => c.paragraphs.map((p, i) => (i === 0 ? lead(p, align) : paragraph(ctx, p, true, align, tone)))
      const highlightList = c.highlights.length > 0 ? [n(ctx, "list", { items: c.highlights, ordered: false, icon: "check" })] : []
      if (variant === "statement") {
        const bgS = bgFor("background")
        const toneS = toneOn(bgS)
        const [first, ...rest] = c.paragraphs
        return section(ctx, kind, [
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "12", align: "start" }, lg: { columns: 2 } },
            children: [
              n(ctx, "stack", {}, {
                style: { base: { direction: "column", gap: "8" } },
                animation: { kind: "slide-up", delayMs: 0 },
                children: [
                  n(ctx, "text", { content: [{ text: SECTION_EYEBROW.about ?? "Sobre" }], variant: "eyebrow" }, { style: { base: { color: toneS === "inverse" ? "onPrimary" : "text" } } }),
                  ...(photo ? [placeholderImage(ctx, c.imageDescription, "4:3")] : []),
                ],
              }),
              n(ctx, "stack", {}, {
                style: { base: { direction: "column", gap: "6" } },
                animation: { kind: "slide-up", delayMs: 120 },
                children: [
                  n(ctx, "heading", { level: level1 ? 1 : 2, text: c.heading }, { style: { base: { fontSize: "4xl", color: toneS === "inverse" ? "onPrimary" : "text" } } }),
                  ...(first ? [n(ctx, "text", { content: [{ text: first }] }, { style: { base: { fontSize: "2xl", color: toneS === "inverse" ? "onPrimary" : "mutedText" } } })] : []),
                  ...rest.map((p) => paragraph(ctx, p, true, "left", toneS)),
                  ...highlightList,
                ],
              }),
            ],
          }),
        ], bgS)
      }
      if (onPhoto) {
        return section(ctx, kind, [
          n(ctx, "stack", {}, {
            style: { base: { direction: "column", gap: "4", align: "center", maxWidth: "lg", textAlign: "center" } },
            animation: { kind: "slide-up", delayMs: 0 },
            children: [
              // Sobre a camada escura o rótulo usa o tom de texto (fica claro), não a cor da marca.
              n(ctx, "text", { content: [{ text: SECTION_EYEBROW.about ?? "Sobre" }], variant: "eyebrow" }, { style: { base: { color: "text", textAlign: "center" } } }),
              h(c.heading, "center"),
              ...paragraphs("center"),
            ],
          }),
          ...(c.highlights.length > 0
            ? [n(ctx, "grid", {}, {
                style: { base: { columns: 1, gap: "4" }, md: { columns: 2 }, lg: { columns: Math.min(4, c.highlights.length) } },
                children: c.highlights.map((hl, i) =>
                  n(ctx, "stack", {}, {
                    style: { base: { direction: "row", gap: "3", align: "center" } },
                    animation: stagger(i),
                    children: [n(ctx, "icon", { name: "check" }, { style: { base: { color: "text" } } }), n(ctx, "text", { content: [{ text: hl }] }, { style: { base: { color: "text", fontWeight: "medium" } } })],
                  }),
                ),
              })]
            : []),
        ], "primary", { ...(photo ? { image: photo } : {}), overlay: "dark" })
      }
      if (overlap) {
        return section(ctx, kind, [
          n(ctx, "grid", {}, {
            style: { base: { columns: 1 }, lg: { columns: 2 } },
            children: [
              // Coluna vazia: o card fica à direita e a foto aparece à esquerda.
              n(ctx, "stack", {}, { style: { base: { direction: "column" } } }),
              n(ctx, "stack", {}, {
                style: { base: { direction: "column", gap: "4", background: "background", radius: "lg", paddingX: "8", paddingY: "12", shadow: "strong" } },
                animation: { kind: "slide-up", delayMs: 0 },
                children: [eyebrow(ctx, SECTION_EYEBROW.about ?? "Sobre"), h(c.heading), ...paragraphs(), ...highlightList],
              }),
            ],
          }),
        ], "background", { ...(photo ? { image: photo } : {}), overlay: "none" })
      }
      if (variant === "editorial" || variant === "image-top") {
        const columns = n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "8", align: "start" }, lg: { columns: 2 } },
          animation: { kind: "slide-up", delayMs: 0 },
          children: [
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "4" } },
              children: [
                eyebrow(ctx, SECTION_EYEBROW.about ?? "Sobre", "left", tone),
                n(ctx, "heading", { level: level1 ? 1 : 2, text: c.heading }, { style: { base: { fontSize: "4xl", color: tone === "inverse" ? "onPrimary" : "text" } } }),
              ],
            }),
            n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "4" } }, children: [...paragraphs(), ...highlightList] }),
          ],
        })
        if (variant === "editorial") return section(ctx, kind, [columns], bg)
        return section(ctx, kind, [placeholderImage(ctx, c.imageDescription, "16:9"), columns], bg)
      }
      const highlightsAsCards = variant === "highlights" && c.highlights.length > 0
      const body = n(ctx, "stack", {}, {
        style: { base: { direction: "column", gap: "4", ...(variant === "text-only" ? { maxWidth: "lg" as const } : {}) } },
        animation: { kind: "slide-up", delayMs: 0 },
        children: [
          eyebrow(ctx, SECTION_EYEBROW.about ?? "Sobre", "left", tone),
          h(c.heading, "left", tone),
          ...paragraphs(),
          ...(highlightsAsCards ? [] : highlightList),
        ],
      })
      if (highlightsAsCards) {
        const card = cardStyle(ctx, bg)
        return section(ctx, kind, [
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "12", align: "center" }, lg: { columns: 2 } },
            children: [
              body,
              n(ctx, "grid", {}, {
                style: { base: { columns: 1, gap: "4" }, md: { columns: 2 } },
                children: c.highlights.map((hl, i) =>
                  n(ctx, "stack", {}, {
                    style: { base: { ...card.style, gap: "3" } },
                    animation: stagger(i),
                    children: [iconOn(ctx, "check", card.tone), n(ctx, "text", { content: [{ text: hl }] }, { style: { base: { color: card.tone === "inverse" ? "onPrimary" : "text", fontWeight: "medium" } } })],
                  }),
                ),
              }),
            ],
          }),
        ], bg)
      }
      if (variant === "text-only" || variant === "highlights") return section(ctx, kind, [body], bg)
      const image = placeholderImage(ctx, c.imageDescription, "4:3")
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "12", align: "center" }, lg: { columns: 2 } },
          children: variant === "image-right" ? [body, image] : [image, body],
        }),
      ], bg)
    }
    case "services":
    case "benefits": {
      const c = content as SectionContent<"services">
      const bg = variant === "band" ? "primary" : bgFor(kind === "benefits" ? "surface" : "background")
      const tone = toneOn(bg)
      if (variant === "split" || variant === "sticky") {
        const sticky = variant === "sticky"
        return section(ctx, kind, [
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "12", align: sticky ? "stretch" : "start" }, lg: { columns: 2 } },
            children: [
              n(ctx, "stack", sticky ? { sticky: true } : {}, {
                style: { base: { direction: "column", gap: "4" } },
                animation: { kind: "slide-up", delayMs: 0 },
                children: [
                  eyebrow(ctx, SECTION_EYEBROW[kind] ?? "", "left", tone),
                  h(c.heading, "left", tone),
                  ...(c.intro ? [n(ctx, "text", { content: [{ text: c.intro }], variant: "lead" }, { style: { base: { color: tone === "inverse" ? "onPrimary" : "mutedText" } } })] : []),
                ],
              }),
              features(ctx, c.items, bg, variant),
            ],
          }),
        ], bg)
      }
      const centeredLook = variant === "centered" || variant === "band"
      const intro = centeredLook
        ? centeredIntro(ctx, kind, c.heading, c.intro || undefined, level1, tone)
        : sectionIntro(ctx, kind, h(c.heading, "left", tone), c.intro || undefined, tone)
      return section(ctx, kind, [intro, features(ctx, c.items, bg, centeredLook ? "centered" : variant)], bg)
    }
    case "gallery": {
      const c = content as SectionContent<"gallery">
      const bg = bgFor("background")
      const tone = toneOn(bg)
      const intro = sectionIntro(ctx, kind, h(c.heading, "left", tone), undefined, tone)
      const photoNode = (description: string, ratio: "4:3" | "16:9" | "1:1" | "3:4", i: number) => {
        const node = placeholderImage(ctx, description, ratio)
        return { ...node, animation: stagger(i) } as SiteNode
      }
      if (variant === "uniform" || variant === "wide") {
        const wide = variant === "wide"
        return section(ctx, kind, [
          intro,
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "4" }, md: { columns: 2 }, ...(wide ? {} : { lg: { columns: 3 } }) },
            children: c.images.map((img, i) => photoNode(img.description, wide ? "16:9" : "4:3", i)),
          }),
        ], bg)
      }
      if (variant === "featured") {
        const [first, ...rest] = c.images
        return section(ctx, kind, [
          intro,
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "4", align: "start" }, lg: { columns: 2 } },
            children: [
              ...(first ? [photoNode(first.description, "1:1", 0)] : []),
              n(ctx, "grid", {}, { style: { base: { columns: 2, gap: "4" } }, children: rest.map((img, i) => photoNode(img.description, "1:1", i + 1)) }),
            ],
          }),
        ], bg)
      }
      if (variant === "split") {
        return section(ctx, kind, [
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "12", align: "center" }, lg: { columns: 2 } },
            children: [
              n(ctx, "stack", {}, {
                style: { base: { direction: "column", gap: "4" } },
                animation: { kind: "slide-up", delayMs: 0 },
                children: [
                  eyebrow(ctx, SECTION_EYEBROW.gallery ?? "Galeria", "left", tone),
                  h(c.heading, "left", tone),
                ],
              }),
              n(ctx, "grid", {}, { style: { base: { columns: 2, gap: "4" } }, children: c.images.slice(0, 4).map((img, i) => photoNode(img.description, "1:1", i)) }),
            ],
          }),
        ], bg)
      }
      const galleryLayout = variant === "masonry" || variant === "strip" || variant === "carousel" || variant === "marquee" ? variant : undefined
      return section(ctx, kind, [
        intro,
        n(ctx, "gallery", { images: c.images.map((img) => ({ source: sourceFor(ctx, img.description), alt: img.description })), ...(galleryLayout ? { layout: galleryLayout } : {}) }, {
          animation: { kind: "fade", delayMs: 100 },
        }),
      ], bg)
    }
    case "faq": {
      const c = content as SectionContent<"faq">
      const bg = bgFor("surface")
      const tone = toneOn(bg)
      const qa = (item: { question: string; answer: string }) => [heading(ctx, 3, item.question, "left", tone), paragraph(ctx, item.answer, true, "left", tone)]
      if (variant === "accordion" || variant === "accordion-split") {
        const accordion = n(ctx, "accordion", { items: c.items.map((i) => ({ question: i.question, answer: i.answer })) }, {
          style: { base: { color: tone === "inverse" ? "onPrimary" : "text" } },
          animation: { kind: "slide-up", delayMs: 100 },
        })
        if (variant === "accordion") {
          return section(ctx, kind, [
            centeredIntro(ctx, kind, c.heading, undefined, level1, tone),
            n(ctx, "stack", {}, { style: { base: { direction: "column", maxWidth: "lg" } }, children: [accordion] }),
          ], bg)
        }
        return section(ctx, kind, [
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "8", align: "start" }, lg: { columns: 2 } },
            children: [sectionIntro(ctx, kind, h(c.heading, "left", tone), undefined, tone), accordion],
          }),
        ], bg)
      }
      if (variant === "cards") {
        const card = cardStyle(ctx, bg)
        return section(ctx, kind, [
          sectionIntro(ctx, kind, h(c.heading, "left", tone), undefined, tone),
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "4" }, md: { columns: 2 } },
            children: c.items.map((item, i) =>
              n(ctx, "stack", {}, {
                style: { base: { ...card.style, gap: "2" } },
                animation: stagger(i),
                children: [heading(ctx, 3, item.question, "left", card.tone), paragraph(ctx, item.answer, true, "left", card.tone)],
              }),
            ),
          }),
        ], bg)
      }
      const list = n(ctx, "stack", {}, {
        style: { base: { direction: "column", gap: "6", ...(variant === "stacked" ? { maxWidth: "lg" as const } : {}) } },
        children: c.items.flatMap((item, i) => [
          ...(i > 0 ? [n(ctx, "divider", {})] : []),
          n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "2" } }, animation: stagger(i), children: qa(item) }),
        ]),
      })
      if (variant === "stacked") return section(ctx, kind, [centeredIntro(ctx, kind, c.heading, undefined, level1, tone), list], bg)
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "8" }, lg: { columns: 2 } },
          children: [sectionIntro(ctx, kind, h(c.heading, "left", tone), undefined, tone), list],
        }),
      ], bg)
    }
    case "cta": {
      const c = content as SectionContent<"cta">
      const photo = ctx.media?.ctaImage
      const phone = digits(ctx.business.phone)
      const button = n(ctx, "button", { label: c.cta.label, href: resolveCta(c.cta.target, ctx), variant: "secondary" })
      if (variant === "centered" || variant === "background") {
        const onPhoto = variant === "background"
        return section(ctx, kind, [
          n(ctx, "stack", {}, {
            style: { base: { direction: "column", gap: "6", align: "center", maxWidth: "lg", textAlign: "center" } },
            animation: { kind: "scale", delayMs: 0 },
            children: [
              h(c.headline, "center", onPhoto ? "base" : "inverse"),
              n(ctx, "text", { content: [{ text: c.text }], variant: "lead" }, { style: { base: { color: onPhoto ? "mutedText" : "onPrimary", textAlign: "center" } } }),
              onPhoto ? n(ctx, "button", { label: c.cta.label, href: resolveCta(c.cta.target, ctx), variant: "primary" }) : button,
            ],
          }),
        ], "primary", onPhoto ? { ...(photo ? { image: photo } : {}), overlay: "dark" } : photo ? { image: photo, overlay: "brand" } : undefined)
      }
      if (variant === "minimal") {
        const outer = options.background === "primary" ? "background" : (options.background ?? "background")
        return section(ctx, kind, [
          n(ctx, "divider", {}),
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "6", align: "center" }, lg: { columns: 2 } },
            animation: { kind: "slide-up", delayMs: 0 },
            children: [
              n(ctx, "stack", {}, {
                style: { base: { direction: "column", gap: "3" } },
                children: [h(c.headline), n(ctx, "text", { content: [{ text: c.text }], variant: "lead" }, { style: { base: { color: "mutedText" } } })],
              }),
              n(ctx, "stack", {}, {
                style: { base: { direction: "row", justify: "start", wrap: true, gap: "3" }, lg: { justify: "end" } },
                children: [n(ctx, "button", { label: c.cta.label, href: resolveCta(c.cta.target, ctx), variant: "primary" })],
              }),
            ],
          }),
        ], outer)
      }
      const actions = variant === "contact" && phone
        ? [
            n(ctx, "button", { label: "Falar no WhatsApp", href: `https://wa.me/${phone}`, variant: "secondary" }),
            n(ctx, "button", { label: "Ligar agora", href: `tel:+${phone}`, variant: "outline" }, { style: { base: { color: "onPrimary" } } }),
          ]
        : [button]
      const inner = n(ctx, "grid", {}, {
        style: { base: { columns: 1, gap: "6", align: "center" }, lg: { columns: 2 } },
        animation: { kind: "scale", delayMs: 0 },
        children: [
          n(ctx, "stack", {}, {
            style: { base: { direction: "column", gap: "3" } },
            children: [h(c.headline, "left", "inverse"), n(ctx, "text", { content: [{ text: c.text }], variant: "lead" }, { style: { base: { color: "onPrimary" } } })],
          }),
          n(ctx, "stack", {}, {
            style: { base: { direction: "row", justify: "start", wrap: true, gap: "3" }, lg: { justify: "end" } },
            children: actions,
          }),
        ],
      })
      if (variant === "card") {
        const outer = options.background ?? "background"
        return section(ctx, kind, [
          n(ctx, "stack", {}, {
            style: { base: { direction: "column", background: "primary", radius: "lg", paddingX: "8", paddingY: "12", ...(ctx.shadows && ctx.shadows !== "none" ? { shadow: ctx.shadows } : {}) } },
            children: [inner],
          }),
        ], outer === "primary" ? "background" : outer)
      }
      return section(ctx, kind, [inner], "primary", photo ? { image: photo, overlay: "brand" } : undefined)
    }
    case "catalog": {
      const c = content as SectionContent<"catalog">
      const bg = bgFor("background")
      const tone = toneOn(bg)
      const intro = sectionIntro(ctx, kind, h(c.heading, "left", tone), c.intro || undefined, tone)
      const cards = catalogCards(ctx, c, bg, variant)
      return section(ctx, kind, [intro, cards], bg)
    }
    case "ticker": {
      const c = content as SectionContent<"ticker">
      const band = variant === "band"
      const bg: Bg = band ? "primary" : (options.background ?? "background")
      const look = variant === "outline" ? "outline" : variant === "pills" ? "pill" : variant === "hatch" ? "hatch" : "text"
      return n(ctx, "section", { anchor: SECTION_ANCHORS.ticker, label: "ticker" }, {
        style: { base: { paddingY: variant === "pills" ? "8" : "6", background: bg, color: toneOn(bg) === "inverse" ? "onPrimary" : "text" }, md: { paddingY: variant === "pills" ? "12" : "8" } },
        children: [
          n(ctx, "marquee", { items: c.items, look, speed: variant === "pills" ? "slow" : "normal", separator: look === "pill" ? "none" : band ? "star" : "dot" }),
        ],
      })
    }
    case "contact": {
      const c = content as SectionContent<"contact">
      const b = ctx.business
      const phone = digits(b.phone)
      const bg = variant === "band" ? "primary" : bgFor("background")
      const tone = toneOn(bg)
      const rows: { icon: IconName; label: string; value: string; href?: string }[] = [
        ...(b.phone && phone ? [{ icon: "phone" as const, label: "Telefone", value: b.phone, href: `tel:+${phone}` }] : []),
        ...(b.phone && phone ? [{ icon: "whatsapp" as const, label: "WhatsApp", value: "Enviar mensagem", href: `https://wa.me/${phone}` }] : []),
        ...(b.email ? [{ icon: "mail" as const, label: "E-mail", value: b.email, href: `mailto:${b.email}` }] : []),
        ...(b.address ? [{ icon: "map-pin" as const, label: "Endereço", value: [b.address, b.city && !b.address.includes(b.city) ? b.city : undefined].filter(Boolean).join(" · ").slice(0, 280) }] : []),
      ]
      const cardBg: Bg = bg === "surface" ? "background" : "surface"
      const row = (r: (typeof rows)[number], rowTone: Tone = "base") =>
        n(ctx, "stack", {}, {
          style: { base: { direction: "row", gap: "4", align: "start" } },
          children: [
            iconOn(ctx, r.icon, rowTone),
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "1" } },
              children: [
                n(ctx, "text", { content: [{ text: r.label }], variant: "label" }, { style: { base: { color: rowTone === "inverse" ? "onPrimary" : "mutedText" } } }),
                n(ctx, "text", { content: [{ text: r.value, ...(r.href ? { href: r.href } : {}) }] }, { style: { base: { color: rowTone === "inverse" ? "onPrimary" : "text", fontWeight: "medium" } } }),
              ],
            }),
          ],
        })
      const card = n(ctx, "stack", {}, {
        style: { base: { direction: "column", gap: "6", paddingX: "8", paddingY: "8", radius: "lg", background: cardBg, border: true } },
        animation: { kind: "slide-up", delayMs: 120 },
        children: rows.flatMap((r, i) => [...(i > 0 ? [n(ctx, "divider", {})] : []), row(r)]),
      })
      const form = n(ctx, "form", { kind: "contact", fields: ["name", "email", "phone", "message"], submitLabel: "Enviar mensagem",
        successMessage: "Mensagem enviada! Retornaremos em breve." }, {
        style: { base: { background: cardBg, paddingX: "8", paddingY: "8", radius: "lg" } },
      })
      const formBlock = c.showForm ? [n(ctx, "stack", {}, { style: { base: { direction: "column", maxWidth: "md" } }, children: [form] })] : []
      const buttons = (justify?: "center") =>
        phone
          ? [n(ctx, "stack", {}, {
              style: { base: { direction: "row", gap: "3", wrap: true, ...(justify ? { justify } : {}) } },
              children: [
                n(ctx, "button", { label: "Falar no WhatsApp", href: `https://wa.me/${phone}`, variant: tone === "inverse" ? "secondary" : "primary" }),
                n(ctx, "button", { label: "Ligar agora", href: `tel:+${phone}`, variant: "outline" }, tone === "inverse" ? { style: { base: { color: "onPrimary" } } } : {}),
              ],
            })]
          : []
      const centeredHead = (withButtons: boolean) =>
        n(ctx, "stack", {}, {
          style: { base: { direction: "column", gap: "6", align: "center", maxWidth: "lg", textAlign: "center" } },
          animation: { kind: "slide-up", delayMs: 0 },
          children: [
            eyebrow(ctx, SECTION_EYEBROW.contact ?? "Contato", "center", tone),
            h(c.heading, "center", tone),
            n(ctx, "text", { content: [{ text: c.text }], variant: "lead" }, { style: { base: { color: tone === "inverse" ? "onPrimary" : "mutedText", textAlign: "center" } } }),
            ...(withButtons ? buttons("center") : []),
          ],
        })
      if (variant === "cards") {
        const look = cardStyle(ctx, bg)
        return section(ctx, kind, [
          centeredHead(false),
          ...(rows.length > 0
            ? [n(ctx, "grid", {}, {
                style: { base: { columns: 1, gap: "4" }, md: { columns: 2 }, lg: { columns: Math.min(4, rows.length) } },
                children: rows.map((r, i) =>
                  n(ctx, "stack", {}, {
                    style: { base: { ...look.style, gap: "3" } },
                    animation: stagger(i),
                    children: [
                      iconOn(ctx, r.icon, look.tone),
                      n(ctx, "text", { content: [{ text: r.label }], variant: "label" }, { style: { base: { color: look.tone === "inverse" ? "onPrimary" : "mutedText" } } }),
                      n(ctx, "text", { content: [{ text: r.value, ...(r.href ? { href: r.href } : {}) }] }, { style: { base: { color: look.tone === "inverse" ? "onPrimary" : "text", fontWeight: "medium" } } }),
                    ],
                  }),
                ),
              })]
            : buttons("center")),
          ...formBlock,
        ], bg)
      }
      if (variant === "band") {
        return section(ctx, kind, [
          centeredHead(true),
          ...(rows.length > 0
            ? [n(ctx, "grid", {}, {
                style: { base: { columns: 1, gap: "6" }, md: { columns: 2 }, lg: { columns: Math.min(4, rows.length) } },
                animation: { kind: "slide-up", delayMs: 120 },
                children: rows.map((r) => row(r, "inverse")),
              })]
            : []),
          ...formBlock,
        ], bg)
      }
      if (variant === "centered") {
        return section(ctx, kind, [
          centeredHead(true),
          ...(c.showForm || rows.length > 0
            ? [n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "6", maxWidth: "md" } }, children: [...(rows.length > 0 ? [card] : []), ...(c.showForm ? [form] : [])] })]
            : []),
        ], bg)
      }
      if (variant === "minimal") {
        return section(ctx, kind, [
          sectionIntro(ctx, kind, h(c.heading, "left", tone), c.text, tone),
          ...(rows.length > 0
            ? [n(ctx, "grid", {}, {
                style: { base: { columns: 1, gap: "6" }, md: { columns: 2 }, lg: { columns: Math.min(4, rows.length) } },
                animation: { kind: "slide-up", delayMs: 120 },
                children: rows.map((r) => row(r, tone)),
              })]
            : []),
          ...buttons(),
          ...formBlock,
        ], bg)
      }
      const side: SiteNode[] = c.showForm ? [form] : rows.length > 0 ? [card] : []
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "12", align: "center" }, lg: { columns: 2 } },
          children: [
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "6" } },
              animation: { kind: "slide-up", delayMs: 0 },
              children: [
                n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "3" } }, children: [eyebrow(ctx, SECTION_EYEBROW.contact ?? "Contato", "left", tone), h(c.heading, "left", tone)] }),
                n(ctx, "text", { content: [{ text: c.text }], variant: "lead" }, { style: { base: { color: tone === "inverse" ? "onPrimary" : "mutedText" } } }),
                ...buttons(),
                ...(c.showForm && rows.length > 0 ? [card] : []),
              ],
            }),
            ...side,
          ],
        }),
      ], bg)
    }
  }
}

/** Origem guardada na seção (editor), quando houver. */
export function sectionSource(node: SiteNode): SectionSource | null {
  if (node.type !== "section") return null
  return node.props.source ?? null
}

/** Dados do documento necessários para remontar seções. */
export function composeContextFor(doc: Pick<SiteDocument, "business" | "theme" | "pages">, newId: () => string = defaultIdFactory()): ComposeContext {
  return {
    business: doc.business,
    paths: new Set(doc.pages.map((p) => p.path)),
    newId,
    layout: doc.theme.layout,
    spacing: doc.theme.spacing,
    shadows: doc.theme.shadows,
  }
}

/**
 * Remonta uma seção a partir da origem (mantém o id da seção). Seções sem
 * origem voltam inalteradas, exceto o nível do título principal.
 */
export function recomposeSection(node: SiteNode, ctx: ComposeContext, level1: boolean, patch: Partial<Pick<SectionSource, "variant" | "content" | "media" | "options">> = {}): SiteNode {
  const src = sectionSource(node)
  if (!src) return node
  const next = { ...src, ...patch }
  const rebuilt = composeSection(next.kind, next.content as SectionContent<SectionKind>, {
    ...ctx,
    media: next.media,
    rating: next.rating,
  }, level1, { variant: next.variant, options: next.options })
  return { ...rebuilt, id: node.id }
}

export interface NavLink {
  label: string
  href: string
}

export function composeHeader(ctx: ComposeContext, links: NavLink[], cta?: { label: string; target: CtaTarget }): SiteNode {
  return n(ctx, "header", {
    brand: ctx.business.name,
    links: links.slice(0, 7),
    ...(cta ? { cta: { label: cta.label, href: resolveCta(cta.target, ctx) } } : {}),
  }, { style: { base: HEADER_STYLE[layoutOf(ctx).header] } })
}

const HEADER_STYLE: Record<Layout["header"], Style> = {
  light: { background: "background", color: "text", paddingX: "4", paddingY: "4", border: true },
  dark: { background: "text", color: "background", paddingX: "4", paddingY: "4" },
  brand: { background: "primary", color: "onPrimary", paddingX: "4", paddingY: "4" },
}

/** Estilo do cabeçalho para a opção de layout escolhida. */
export function headerStyle(option: Layout["header"]): Style {
  return { ...HEADER_STYLE[option] }
}

/** Contatos do rodapé a partir dos dados reais do negócio. */
export function footerContact(b: SiteDocument["business"]): Extract<SiteNode, { type: "footer" }>["props"]["contact"] {
  const phone = digits(b.phone)
  return [
    ...(b.phone && phone ? [{ icon: "phone" as const, label: b.phone.slice(0, 120), href: `tel:+${phone}` }] : []),
    ...(b.email ? [{ icon: "mail" as const, label: b.email.slice(0, 120), href: `mailto:${b.email}` }] : []),
    ...(b.address ? [{ icon: "map-pin" as const, label: b.address.slice(0, 120) }] : []),
  ]
}

/** Cor do rodapé: contraste (cor do texto), suave (superfície) ou cor da marca. */
export const FOOTER_TONES = ["contrast", "soft", "brand"] as const
export type FooterTone = (typeof FOOTER_TONES)[number]
const FOOTER_STYLE: Record<FooterTone, Style> = {
  contrast: { background: "text", color: "background", paddingX: "4", paddingY: "16" },
  soft: { background: "surface", color: "text", paddingX: "4", paddingY: "16" },
  brand: { background: "primary", color: "onPrimary", paddingX: "4", paddingY: "16" },
}

export function footerStyle(tone: FooterTone): Style {
  return { ...FOOTER_STYLE[tone] }
}

export function footerToneOf(style: Style | undefined): FooterTone {
  return style?.background === "surface" ? "soft" : style?.background === "primary" ? "brand" : "contrast"
}

/**
 * Tom padrão do rodapé: em tema escuro, "contraste" (cor do texto, clara)
 * viraria um rodapé claro destoando do site; usa a superfície.
 */
export function defaultFooterTone(colors: Pick<Palette, "background">): FooterTone {
  return relativeLuminance(colors.background) < 0.18 ? "soft" : "contrast"
}

export function composeFooter(ctx: ComposeContext, links: NavLink[], tagline: string, tone: FooterTone = "contrast"): SiteNode {
  const b = ctx.business
  return n(ctx, "footer", {
    brand: b.name,
    tagline,
    links: links.slice(0, 10),
    contact: footerContact(b),
    legal: `© ${new Date().getFullYear()} ${b.name}. Todos os direitos reservados.`,
  }, { style: { base: footerStyle(tone) } })
}

export function composePage(ctx: ComposeContext, sections: SiteNode[]): SiteNode {
  return n(ctx, "page", {}, { children: sections })
}

/** Item do catálogo encontrado pelo caminho /catalogo/<trecho>, com a seção e a página de origem. */
export interface CatalogItemMatch {
  item: CatalogItem
  index: number
  content: SectionContent<"catalog">
  media: MediaLibrary | undefined
  /** Caminho da página onde está o catálogo (link "voltar"). */
  pagePath: string
}

export function findCatalogItem(pages: readonly { path: string; root: SiteNode }[], path: string): CatalogItemMatch | null {
  const slug = catalogSlugFromPath(path)
  if (!slug) return null
  for (const page of pages) {
    for (const node of page.root.children ?? []) {
      const src = sectionSource(node)
      if (src?.kind !== "catalog") continue
      const content = src.content as SectionContent<"catalog">
      const index = catalogItemSlugs(content.items ?? []).indexOf(slug)
      const item = content.items?.[index]
      if (item) return { item, index, content, media: src.media, pagePath: page.path }
    }
  }
  return null
}

/**
 * Página de um item do catálogo, montada na hora a partir da seção (não é
 * guardada no documento): foto, preço, descrição completa, botão de pedido e
 * outros itens.
 */
export function composeCatalogItemPage(baseCtx: ComposeContext, match: CatalogItemMatch): SiteNode {
  const ctx: ComposeContext = { ...baseCtx, media: match.media }
  const { item, content } = match
  const pad = SECTION_PADDING[ctx.spacing ?? "normal"]
  const paragraphs = item.description
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 8)
  const hasPrice = item.price.trim() !== ""
  const info = n(ctx, "stack", {}, {
    style: { base: { direction: "column", gap: "4" } },
    animation: { kind: "slide-up", delayMs: 0 },
    children: [
      n(ctx, "text", { content: [{ text: "← Voltar ao catálogo", href: match.pagePath }], variant: "label" }, { style: { base: { color: "mutedText" } } }),
      ...(item.category.trim() ? [eyebrow(ctx, item.category.trim())] : []),
      heading(ctx, 1, item.name),
      n(ctx, "text", { content: [{ text: catalogPriceLabel(item) }], variant: hasPrice ? "stat" : "lead" }, { style: { base: { color: hasPrice ? "primary" : "mutedText" } } }),
      n(ctx, "text", { content: [{ text: item.summary }], variant: "lead" }, { style: { base: { color: "mutedText" } } }),
      ...paragraphs.map((p) => paragraph(ctx, p, false)),
      n(ctx, "stack", {}, {
        style: { base: { direction: "row", gap: "3", wrap: true } },
        children: [orderButton(ctx, item, content.orderLabel, "primary")],
      }),
    ],
  })
  const main = n(ctx, "section", { anchor: "inicio", label: "catalog" }, {
    style: { base: { paddingY: pad.base, paddingX: "4", background: "background" }, md: { paddingY: pad.md } },
    children: [
      n(ctx, "container", {}, {
        style: { base: { maxWidth: "xl", gap: pad.gap } },
        children: [
          n(ctx, "grid", {}, {
            style: { base: { columns: 1, gap: "12", align: "start" }, lg: { columns: 2 } },
            children: [placeholderImage(ctx, item.imageDescription, "4:3", true), info],
          }),
        ],
      }),
    ],
  })
  const others = (content.items ?? []).map((_, i) => i).filter((i) => i !== match.index).slice(0, 3)
  if (others.length === 0) return composePage(ctx, [main])
  const more = n(ctx, "section", { anchor: "veja-tambem", label: "catalog" }, {
    style: { base: { paddingY: pad.base, paddingX: "4", background: "surface" }, md: { paddingY: pad.md } },
    children: [
      n(ctx, "container", {}, {
        style: { base: { maxWidth: "xl", gap: pad.gap } },
        children: [heading(ctx, 2, "Veja também"), catalogCards(ctx, content, "surface", "grid", others)],
      }),
    ],
  })
  return composePage(ctx, [main, more])
}

/** Caminhos das páginas de item de todos os catálogos do site (sitemap). */
export function catalogItemPaths(pages: readonly { root: SiteNode }[]): string[] {
  const out = new Set<string>()
  for (const page of pages) {
    for (const node of page.root.children ?? []) {
      const src = sectionSource(node)
      if (src?.kind !== "catalog") continue
      for (const slug of catalogItemSlugs((src.content as SectionContent<"catalog">).items ?? [])) out.add(catalogItemPath(slug))
    }
  }
  return [...out]
}

/** Item do catálogo como vem do cadastro (banco), com a foto enviada, se houver. */
export interface CatalogEntry {
  name: string
  category: string
  summary: string
  description: string
  price: string
  image: Photo | null
}

/**
 * Coloca os itens do cadastro nas seções de catálogo das páginas (remonta a
 * seção mantendo o id). Sem itens, as seções de catálogo são retiradas.
 */
export function applyCatalogItems<P extends { root: SiteNode }>(pages: readonly P[], entries: readonly CatalogEntry[], ctx: ComposeContext): P[] {
  const used = new Map<string, number>()
  const items: CatalogItem[] = []
  const images: Record<string, Photo> = {}
  for (const e of entries.slice(0, 100)) {
    const base = `Foto de ${e.name}`.slice(0, 190)
    const count = (used.get(base) ?? 0) + 1
    used.set(base, count)
    const imageDescription = count === 1 ? base : `${base} (${String(count)})`
    items.push({ name: e.name, category: e.category, summary: e.summary, description: e.description, price: e.price, imageDescription })
    if (e.image) images[imageDescription] = e.image
  }
  return pages.map((page) => {
    const children = page.root.children ?? []
    if (!children.some((n) => sectionSource(n)?.kind === "catalog")) return page
    const next = children.flatMap((node, i) => {
      const src = sectionSource(node)
      if (src?.kind !== "catalog") return [node]
      if (items.length === 0) return []
      const content = { ...(src.content as SectionContent<"catalog">), items }
      return [recomposeSection(node, ctx, i === 0, { content, media: { images } })]
    })
    return { ...page, root: { ...page.root, children: next } as SiteNode }
  })
}

/** Itens de exemplo só para a prévia do editor quando ainda não há cadastro. */
export const CATALOG_SAMPLE_ENTRIES: readonly CatalogEntry[] = [1, 2, 3].map((i) => ({
  name: `Exemplo de item ${String(i)}`,
  category: "Exemplo",
  summary: "Os itens reais são cadastrados no formulário do catálogo.",
  description: "",
  price: i === 2 ? "" : "R$ 0,00",
  image: null,
}))
