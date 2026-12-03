import { z } from "zod"
import type { SiteDocument } from "./document"
import type { Backdrop, MediaLibrary, StockImage } from "./media"
import { iconSchema, type IconName, type ImageSource, type SiteNode, type Style } from "./node"
import { LAYOUT_DEFAULTS, type Layout, type Theme } from "./tokens"

/**
 * Seções pré-definidas: o conteúdo de cada uma é um objeto PLANO (adequado a
 * saída estruturada de LLM, que não aceita schemas recursivos) e o layout é
 * montado de forma determinística aqui. Também reutilizado pelo editor
 * (Etapa 5) para inserir seções.
 *
 * Regra de veracidade: nenhuma seção exibe fatos que não vieram dos dados do
 * lead (avaliação, contato, endereço) — números, depoimentos e prêmios não
 * existem no catálogo.
 */

const text = (max: number) => z.string().min(1).max(max)

export const ctaTargetSchema = z.enum(["contact", "whatsapp", "phone", "services"])
export type CtaTarget = z.infer<typeof ctaTargetSchema>

const ctaSchema = z.object({ label: text(40), target: ctaTargetSchema }).strict()
const featureItemSchema = z.object({ title: text(80), description: text(300), icon: iconSchema }).strict()

export const SECTION_CONTENT_SCHEMAS = {
  hero: z
    .object({
      eyebrow: z.string().max(60),
      headline: text(90),
      subheadline: text(240),
      primaryCta: ctaSchema,
      imageDescription: text(200),
    })
    .strict(),
  about: z
    .object({
      heading: text(80),
      paragraphs: z.array(text(600)).min(1).max(3),
      highlights: z.array(text(120)).max(4),
      imageDescription: text(200),
    })
    .strict(),
  services: z
    .object({ heading: text(80), intro: z.string().max(300), items: z.array(featureItemSchema).min(2).max(8) })
    .strict(),
  benefits: z
    .object({ heading: text(80), intro: z.string().max(300), items: z.array(featureItemSchema).min(2).max(6) })
    .strict(),
  gallery: z
    .object({ heading: text(80), images: z.array(z.object({ description: text(200) }).strict()).min(3).max(6) })
    .strict(),
  faq: z
    .object({
      heading: text(80),
      items: z.array(z.object({ question: text(160), answer: text(600) }).strict()).min(2).max(6),
    })
    .strict(),
  cta: z.object({ headline: text(90), text: text(300), cta: ctaSchema }).strict(),
  contact: z.object({ heading: text(80), text: text(300), showForm: z.boolean() }).strict(),
} as const

export type SectionKind = keyof typeof SECTION_CONTENT_SCHEMAS
export const SECTION_KINDS = Object.keys(SECTION_CONTENT_SCHEMAS) as SectionKind[]
export const sectionKindSchema = z.enum(SECTION_KINDS as [SectionKind, ...SectionKind[]])
export type SectionContent<K extends SectionKind> = z.infer<(typeof SECTION_CONTENT_SCHEMAS)[K]>

export const SECTION_ANCHORS: Record<SectionKind, string> = {
  hero: "inicio",
  about: "sobre",
  services: "servicos",
  benefits: "diferenciais",
  gallery: "galeria",
  faq: "perguntas",
  cta: "chamada",
  contact: "contato",
}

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
}

/**
 * Abertura editorial da seção: eyebrow + título à esquerda e introdução à
 * direita em telas largas; empilhado no celular.
 */
function sectionIntro(ctx: ComposeContext, kind: SectionKind, title: SiteNode, intro: string | undefined): SiteNode {
  const left = n(ctx, "stack", {}, {
    style: { base: { direction: "column", gap: "3" } },
    children: [eyebrow(ctx, SECTION_EYEBROW[kind] ?? ""), title],
  })
  if (!intro) return n(ctx, "stack", {}, { style: { base: { direction: "column", maxWidth: "lg" } }, animation: { kind: "slide-up", delayMs: 0 }, children: [left] })
  return n(ctx, "grid", {}, {
    style: { base: { columns: 1, gap: "4", align: "end" }, lg: { columns: 2 } },
    animation: { kind: "slide-up", delayMs: 0 },
    children: [left, n(ctx, "text", { content: [{ text: intro }], variant: "lead" }, { style: { base: { color: "mutedText" } } })],
  })
}

/** Foto do banco para a descrição, quando resolvida. */
const stockFor = (ctx: ComposeContext, description: string): StockImage | undefined => ctx.media?.images[description]

const sourceFor = (ctx: ComposeContext, description: string): ImageSource =>
  stockFor(ctx, description) ?? { kind: "placeholder", description }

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

function section(ctx: ComposeContext, kind: SectionKind, children: SiteNode[], background: Bg = "background", backdrop?: Backdrop) {
  const pad = SECTION_PADDING[ctx.spacing ?? "normal"]
  return n(ctx, "section", { anchor: SECTION_ANCHORS[kind], label: kind, ...(backdrop ? { backdrop } : {}) }, {
    style: { base: { paddingY: backdrop && kind === "hero" ? "24" : pad.base, paddingX: "4", background }, md: { paddingY: backdrop && kind === "hero" ? "24" : pad.md } },
    children: [n(ctx, "container", {}, { style: { base: { maxWidth: "xl", gap: pad.gap } }, children })],
  })
}

/** Estilo do card conforme o layout; `on` é o fundo da seção em que ele está. */
function cardStyle(ctx: ComposeContext, on: Bg): { style: Style; tone: Tone } {
  const cards = layoutOf(ctx).cards
  const contrast: Bg = on === "surface" ? "background" : "surface"
  const shadow = ctx.shadows === "strong" ? "strong" : "soft"
  const base: Style = { direction: "column", gap: "4", paddingX: "8", paddingY: "8", radius: "lg" }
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

function features(ctx: ComposeContext, items: z.infer<typeof featureItemSchema>[], on: Bg): SiteNode {
  const layout = layoutOf(ctx).features
  if (layout === "list") {
    return n(ctx, "grid", {}, {
      style: { base: { columns: 1, gap: "8" }, md: { columns: 2 } },
      children: items.map((item, i) =>
        n(ctx, "stack", {}, {
          style: { base: { direction: "row", gap: "4", align: "start" } },
          animation: stagger(i),
          children: [
            n(ctx, "icon", { name: item.icon as IconName }),
            n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "2" } }, children: [heading(ctx, 3, item.title), paragraph(ctx, item.description)] }),
          ],
        }),
      ),
    })
  }
  if (layout === "rows") {
    return n(ctx, "stack", {}, {
      style: { base: { direction: "column", gap: "6", maxWidth: "lg" } },
      children: items.flatMap((item, i) => [
        ...(i > 0 ? [n(ctx, "divider", {})] : []),
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "3" }, md: { columns: 3 } },
          animation: stagger(i),
          children: [
            n(ctx, "stack", {}, { style: { base: { direction: "row", gap: "3", align: "center" } }, children: [n(ctx, "icon", { name: item.icon as IconName }), heading(ctx, 3, item.title)] }),
            n(ctx, "stack", {}, { style: { base: { direction: "column" } }, children: [paragraph(ctx, item.description)] }),
          ],
        }),
      ]),
    })
  }
  const card = cardStyle(ctx, on)
  const columns = items.length % 3 === 0 ? 3 : items.length === 4 || items.length === 8 ? 4 : 2
  return n(ctx, "grid", {}, {
    style: { base: { columns: 1, gap: "4" }, md: { columns: 2 }, lg: { columns } },
    children: items.map((item, i) =>
      n(ctx, "stack", {}, {
        style: { base: card.style },
        animation: stagger(i),
        children: [
          n(ctx, "stack", {}, {
            style: { base: { direction: "row", justify: "between", align: "start" } },
            children: [
              n(ctx, "icon", { name: item.icon as IconName }),
              n(ctx, "text", { content: [{ text: String(i + 1).padStart(2, "0") }], variant: "label" }, { style: { base: { color: card.tone === "inverse" ? "onPrimary" : "mutedText" } } }),
            ],
          }),
          heading(ctx, 3, item.title, "left", card.tone),
          paragraph(ctx, item.description, true, "left", card.tone),
        ],
      }),
    ),
  })
}

/**
 * Monta a seção `kind` com o conteúdo informado. `level1` indica se o título
 * da seção é o H1 da página (somente uma por página). O layout vem de
 * `ctx.layout` (padrão: LAYOUT_DEFAULTS).
 */
export function composeSection<K extends SectionKind>(kind: K, raw: SectionContent<K>, ctx: ComposeContext, level1 = false): SiteNode {
  const content = SECTION_CONTENT_SCHEMAS[kind].parse(raw) as SectionContent<SectionKind>
  const layout = layoutOf(ctx)
  const h = (value: string, align: "left" | "center" = "left", tone: Tone = "base") => heading(ctx, level1 ? 1 : 2, value, align, tone)

  switch (kind) {
    case "hero": {
      const c = content as SectionContent<"hero">
      const heroPhoto = layout.hero === "immersive" ? stockFor(ctx, c.imageDescription) : undefined
      const immersive = heroPhoto !== undefined
      const banner = layout.hero === "banner"
      // Sobre foto/vídeo o texto usa os tons base; o renderer os deixa claros sobre a camada escura.
      const filled = !immersive && (banner || layout.rhythm === "contrast")
      // Imersivo: texto à esquerda, como capa de revista. Sem foto, vira centralizado.
      const centered = !immersive && (banner || layout.hero === "centered" || layout.hero === "immersive")
      const align = centered ? "center" : "left"
      const primaryHref = resolveCta(c.primaryCta.target, ctx)
      const contactHref = resolveCta("contact", ctx)
      const textCol: SiteNode[] = [
        ...(c.eyebrow ? [n(ctx, "text", { content: [{ text: c.eyebrow }], variant: "eyebrow" }, { style: { base: { color: filled ? "onPrimary" : immersive ? "text" : "primary", textAlign: align } } })] : []),
        n(ctx, "heading", { level: level1 ? 1 : 2, text: c.headline }, {
          style: { base: { fontSize: "5xl", color: filled ? "onPrimary" : "text", textAlign: align } },
        }),
        n(ctx, "text", { content: [{ text: c.subheadline }], variant: "lead" }, { style: { base: { color: filled ? "onPrimary" : "mutedText", textAlign: align } } }),
        n(ctx, "stack", {}, {
          style: { base: { direction: "row", gap: "3", wrap: true, align: "center", ...(centered ? { justify: "center" as const } : {}) } },
          children: [
            n(ctx, "button", { label: c.primaryCta.label, href: primaryHref, variant: filled ? "secondary" : "primary" }),
            ...(primaryHref !== contactHref
              ? [n(ctx, "button", { label: "Ver contatos", href: contactHref, variant: "outline" }, filled ? { style: { base: { color: "onPrimary" } } } : {})]
              : []),
          ],
        }),
        ...(ctx.rating
          ? [n(ctx, "text", { content: [{ text: `★ ${ctx.rating.value.toFixed(1).replace(".", ",")}`, bold: true }, { text: ` · ${String(ctx.rating.count)} avaliações no Google` }] },
              { style: { base: { color: filled ? "onPrimary" : "mutedText", fontSize: "sm", textAlign: align } } })]
          : []),
      ]
      const text = n(ctx, "stack", {}, {
        style: { base: { direction: "column", gap: "6", ...(centered ? { align: "center" as const, maxWidth: "lg" as const } : {}) } },
        animation: { kind: "slide-up", delayMs: 0 },
        children: textCol,
      })
      const background: Bg = filled || immersive ? "primary" : "background"
      if (heroPhoto) {
        const video = ctx.media?.heroVideo
        // Imersivo: o texto fica alinhado à esquerda dentro da coluna (não centralizado na tela).
        const wrapped = n(ctx, "grid", {}, { style: { base: { columns: 1 }, lg: { columns: 2 } }, children: [text] })
        return section(ctx, kind, [wrapped], background, { image: heroPhoto, ...(video ? { video } : {}), overlay: "dark" })
      }
      if (banner) return section(ctx, kind, [text], background)
      if (centered) return section(ctx, kind, [text, placeholderImage(ctx, c.imageDescription, "16:9", true)], background)
      const image = placeholderImage(ctx, c.imageDescription, "4:3", true)
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "12", align: "center" }, lg: { columns: 2 } },
          children: layout.hero === "split-reverse" ? [image, text] : [text, image],
        }),
      ], background)
    }
    case "about": {
      const c = content as SectionContent<"about">
      const bg = backgroundFor(ctx, kind, "surface")
      const body = n(ctx, "stack", {}, {
        style: { base: { direction: "column", gap: "4", ...(layout.about === "text-only" ? { maxWidth: "lg" as const } : {}) } },
        animation: { kind: "slide-up", delayMs: 0 },
        children: [
          eyebrow(ctx, SECTION_EYEBROW.about ?? "Sobre"),
          h(c.heading),
          ...c.paragraphs.map((p, i) => (i === 0 ? n(ctx, "text", { content: [{ text: p }], variant: "lead" }, { style: { base: { color: "text" } } }) : paragraph(ctx, p))),
          ...(c.highlights.length > 0 ? [n(ctx, "list", { items: c.highlights, ordered: false, icon: "check" })] : []),
        ],
      })
      if (layout.about === "text-only") return section(ctx, kind, [body], bg)
      const image = placeholderImage(ctx, c.imageDescription, "4:3")
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "12", align: "center" }, lg: { columns: 2 } },
          children: layout.about === "image-right" ? [body, image] : [image, body],
        }),
      ], bg)
    }
    case "services":
    case "benefits": {
      const c = content as SectionContent<"services">
      const bg = backgroundFor(ctx, kind, kind === "benefits" ? "surface" : "background")
      return section(ctx, kind, [sectionIntro(ctx, kind, h(c.heading), c.intro || undefined), features(ctx, c.items, bg)], bg)
    }
    case "gallery": {
      const c = content as SectionContent<"gallery">
      return section(ctx, kind, [
        sectionIntro(ctx, kind, h(c.heading), undefined),
        n(ctx, "gallery", { images: c.images.map((img) => ({ source: sourceFor(ctx, img.description), alt: img.description })) }, {
          animation: { kind: "fade", delayMs: 100 },
        }),
      ], backgroundFor(ctx, kind, "background"))
    }
    case "faq": {
      const c = content as SectionContent<"faq">
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "8" }, lg: { columns: 2 } },
          children: [
            sectionIntro(ctx, kind, h(c.heading), undefined),
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "6" } },
              children: c.items.flatMap((item, i) => [
                ...(i > 0 ? [n(ctx, "divider", {})] : []),
                n(ctx, "stack", {}, {
                  style: { base: { direction: "column", gap: "2" } },
                  animation: stagger(i),
                  children: [heading(ctx, 3, item.question), paragraph(ctx, item.answer)],
                }),
              ]),
            }),
          ],
        }),
      ], backgroundFor(ctx, kind, "surface"))
    }
    case "cta": {
      const c = content as SectionContent<"cta">
      const photo = ctx.media?.ctaImage
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "6", align: "center" }, lg: { columns: 2 } },
          animation: { kind: "scale", delayMs: 0 },
          children: [
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "3" } },
              children: [h(c.headline, "left", "inverse"), n(ctx, "text", { content: [{ text: c.text }], variant: "lead" }, { style: { base: { color: "onPrimary" } } })],
            }),
            n(ctx, "stack", {}, {
              style: { base: { direction: "row", justify: "start", wrap: true, gap: "3" }, lg: { justify: "end" } },
              children: [n(ctx, "button", { label: c.cta.label, href: resolveCta(c.cta.target, ctx), variant: "secondary" })],
            }),
          ],
        }),
      ], "primary", photo ? { image: photo, overlay: "brand" } : undefined)
    }
    case "contact": {
      const c = content as SectionContent<"contact">
      const b = ctx.business
      const phone = digits(b.phone)
      const bg = backgroundFor(ctx, kind, "background")
      const rows: { icon: IconName; label: string; value: string; href?: string }[] = [
        ...(b.phone && phone ? [{ icon: "phone" as const, label: "Telefone", value: b.phone, href: `tel:+${phone}` }] : []),
        ...(b.phone && phone ? [{ icon: "whatsapp" as const, label: "WhatsApp", value: "Enviar mensagem", href: `https://wa.me/${phone}` }] : []),
        ...(b.email ? [{ icon: "mail" as const, label: "E-mail", value: b.email, href: `mailto:${b.email}` }] : []),
        ...(b.address ? [{ icon: "map-pin" as const, label: "Endereço", value: [b.address, b.city && !b.address.includes(b.city) ? b.city : undefined].filter(Boolean).join(" · ").slice(0, 280) }] : []),
      ]
      const card = n(ctx, "stack", {}, {
        style: { base: { direction: "column", gap: "6", paddingX: "8", paddingY: "8", radius: "lg", background: bg === "surface" ? "background" : "surface", border: true } },
        animation: { kind: "slide-up", delayMs: 120 },
        children: rows.flatMap((r, i) => [
          ...(i > 0 ? [n(ctx, "divider", {})] : []),
          n(ctx, "stack", {}, {
            style: { base: { direction: "row", gap: "4", align: "start" } },
            children: [
              n(ctx, "icon", { name: r.icon }),
              n(ctx, "stack", {}, {
                style: { base: { direction: "column", gap: "1" } },
                children: [
                  n(ctx, "text", { content: [{ text: r.label }], variant: "label" }, { style: { base: { color: "mutedText" } } }),
                  n(ctx, "text", { content: [{ text: r.value, ...(r.href ? { href: r.href } : {}) }] }, { style: { base: { color: "text", fontWeight: "medium" } } }),
                ],
              }),
            ],
          }),
        ]),
      })
      const side: SiteNode[] = c.showForm
        ? [n(ctx, "form", { kind: "contact", fields: ["name", "email", "phone", "message"], submitLabel: "Enviar mensagem",
            successMessage: "Mensagem enviada! Retornaremos em breve." }, {
            style: { base: { background: bg === "surface" ? "background" : "surface", paddingX: "8", paddingY: "8", radius: "lg" } },
          })]
        : rows.length > 0 ? [card] : []
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "12", align: "center" }, lg: { columns: 2 } },
          children: [
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "6" } },
              animation: { kind: "slide-up", delayMs: 0 },
              children: [
                n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "3" } }, children: [eyebrow(ctx, SECTION_EYEBROW.contact ?? "Contato"), h(c.heading)] }),
                n(ctx, "text", { content: [{ text: c.text }], variant: "lead" }, { style: { base: { color: "mutedText" } } }),
                ...(phone
                  ? [n(ctx, "stack", {}, {
                      style: { base: { direction: "row", gap: "3", wrap: true } },
                      children: [
                        n(ctx, "button", { label: "Falar no WhatsApp", href: `https://wa.me/${phone}`, variant: "primary" }),
                        n(ctx, "button", { label: "Ligar agora", href: `tel:+${phone}`, variant: "outline" }),
                      ],
                    })]
                  : []),
                ...(c.showForm && rows.length > 0 ? [card] : []),
              ],
            }),
            ...side,
          ],
        }),
      ], bg)
    }
  }
  throw new Error(`Seção desconhecida: ${String(kind)}`)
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

export function composeFooter(ctx: ComposeContext, links: NavLink[], tagline: string): SiteNode {
  const b = ctx.business
  const phone = digits(b.phone)
  return n(ctx, "footer", {
    brand: b.name,
    tagline,
    links: links.slice(0, 10),
    contact: [
      ...(b.phone && phone ? [{ icon: "phone" as const, label: b.phone, href: `tel:+${phone}` }] : []),
      ...(b.email ? [{ icon: "mail" as const, label: b.email, href: `mailto:${b.email}` }] : []),
      ...(b.address ? [{ icon: "map-pin" as const, label: b.address.slice(0, 120) }] : []),
    ],
    legal: `© ${new Date().getFullYear()} ${b.name}. Todos os direitos reservados.`,
  }, { style: { base: { background: "text", color: "background", paddingX: "4", paddingY: "16" } } })
}

export function composePage(ctx: ComposeContext, sections: SiteNode[]): SiteNode {
  return n(ctx, "page", {}, { children: sections })
}
