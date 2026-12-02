import { z } from "zod"
import type { SiteDocument } from "./document"
import { iconSchema, type IconName, type SiteNode } from "./node"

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

const heading = (ctx: ComposeContext, level: 1 | 2 | 3, value: string, align: "left" | "center" = "left") =>
  n(ctx, "heading", { level, text: value }, { style: { base: { textAlign: align, color: "text" } } })
const paragraph = (ctx: ComposeContext, value: string, muted = true, align: "left" | "center" = "left") =>
  n(ctx, "text", { content: [{ text: value }] }, { style: { base: { color: muted ? "mutedText" : "text", textAlign: align } } })
const placeholderImage = (ctx: ComposeContext, description: string, ratio: "4:3" | "16:9" | "1:1" | "3:2", priority = false) =>
  n(ctx, "image", { source: { kind: "placeholder", description }, alt: description, aspectRatio: ratio, ...(priority ? { priority: true } : {}) },
    { style: { base: { radius: "lg" } } })

function section(ctx: ComposeContext, kind: SectionKind, children: SiteNode[], background: "background" | "surface" | "primary" = "background") {
  return n(ctx, "section", { anchor: SECTION_ANCHORS[kind], label: kind }, {
    style: { base: { paddingY: "16", paddingX: "4", background }, md: { paddingY: "24" } },
    children: [n(ctx, "container", {}, { style: { base: { maxWidth: "xl", gap: "8" } }, children })],
  })
}

function featureGrid(ctx: ComposeContext, items: z.infer<typeof featureItemSchema>[]) {
  return n(ctx, "grid", {}, {
    style: { base: { columns: 1, gap: "6" }, md: { columns: 2 }, lg: { columns: items.length % 3 === 0 ? 3 : 2 } },
    children: items.map((item) =>
      n(ctx, "stack", {}, {
        style: { base: { direction: "column", gap: "3", paddingX: "6", paddingY: "6", background: "surface", radius: "lg", border: true } },
        animation: { kind: "fade", delayMs: 0 },
        children: [n(ctx, "icon", { name: item.icon as IconName }), heading(ctx, 3, item.title), paragraph(ctx, item.description)],
      }),
    ),
  })
}

/**
 * Monta a seção `kind` com o conteúdo informado. `level1` indica se o título
 * da seção é o H1 da página (somente uma por página).
 */
export function composeSection<K extends SectionKind>(kind: K, raw: SectionContent<K>, ctx: ComposeContext, level1 = false): SiteNode {
  const content = SECTION_CONTENT_SCHEMAS[kind].parse(raw) as SectionContent<SectionKind>
  const h = (value: string, align: "left" | "center" = "left") => heading(ctx, level1 ? 1 : 2, value, align)

  switch (kind) {
    case "hero": {
      const c = content as SectionContent<"hero">
      const textCol: SiteNode[] = [
        ...(c.eyebrow ? [n(ctx, "text", { content: [{ text: c.eyebrow, bold: true }] }, { style: { base: { color: "primary", fontSize: "sm" } } })] : []),
        n(ctx, "heading", { level: level1 ? 1 : 2, text: c.headline }, { style: { base: { fontSize: "4xl", color: "text" }, lg: { fontSize: "5xl" } } }),
        n(ctx, "text", { content: [{ text: c.subheadline }] }, { style: { base: { fontSize: "lg", color: "mutedText" } } }),
        n(ctx, "stack", {}, {
          style: { base: { direction: "row", gap: "3", wrap: true } },
          children: [
            n(ctx, "button", { label: c.primaryCta.label, href: resolveCta(c.primaryCta.target, ctx), variant: "primary" }),
            ...(ctx.rating
              ? [n(ctx, "text", { content: [{ text: `★ ${ctx.rating.value.toFixed(1).replace(".", ",")} no Google (${ctx.rating.count} avaliações)` }] },
                  { style: { base: { color: "mutedText", fontSize: "sm" } } })]
              : []),
          ],
        }),
      ]
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "8", align: "center" }, lg: { columns: 2 } },
          children: [
            n(ctx, "stack", {}, { style: { base: { direction: "column", gap: "4" } }, animation: { kind: "slide-up", delayMs: 0 }, children: textCol }),
            placeholderImage(ctx, c.imageDescription, "4:3", true),
          ],
        }),
      ])
    }
    case "about": {
      const c = content as SectionContent<"about">
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "8", align: "center" }, lg: { columns: 2 } },
          children: [
            placeholderImage(ctx, c.imageDescription, "4:3"),
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "4" } },
              children: [
                h(c.heading),
                ...c.paragraphs.map((p) => paragraph(ctx, p)),
                ...(c.highlights.length > 0 ? [n(ctx, "list", { items: c.highlights, ordered: false, icon: "check" })] : []),
              ],
            }),
          ],
        }),
      ], "surface")
    }
    case "services":
    case "benefits": {
      const c = content as SectionContent<"services">
      return section(ctx, kind, [
        n(ctx, "stack", {}, {
          style: { base: { direction: "column", gap: "3", align: "center" } },
          children: [h(c.heading, "center"), ...(c.intro ? [paragraph(ctx, c.intro, true, "center")] : [])],
        }),
        featureGrid(ctx, c.items),
      ], kind === "benefits" ? "surface" : "background")
    }
    case "gallery": {
      const c = content as SectionContent<"gallery">
      return section(ctx, kind, [
        h(c.heading, "center"),
        n(ctx, "gallery", { images: c.images.map((img) => ({ source: { kind: "placeholder" as const, description: img.description }, alt: img.description })) }),
      ])
    }
    case "faq": {
      const c = content as SectionContent<"faq">
      return section(ctx, kind, [
        h(c.heading, "center"),
        n(ctx, "stack", {}, {
          style: { base: { direction: "column", gap: "6", maxWidth: "md" } },
          children: c.items.flatMap((item) => [heading(ctx, 3, item.question), paragraph(ctx, item.answer)]),
        }),
      ], "surface")
    }
    case "cta": {
      const c = content as SectionContent<"cta">
      return section(ctx, kind, [
        n(ctx, "stack", {}, {
          style: { base: { direction: "column", gap: "4", align: "center", textAlign: "center" } },
          children: [
            n(ctx, "heading", { level: level1 ? 1 : 2, text: c.headline }, { style: { base: { color: "onPrimary", textAlign: "center" } } }),
            n(ctx, "text", { content: [{ text: c.text }] }, { style: { base: { color: "onPrimary", textAlign: "center" } } }),
            n(ctx, "button", { label: c.cta.label, href: resolveCta(c.cta.target, ctx), variant: "secondary" }),
          ],
        }),
      ], "primary")
    }
    case "contact": {
      const c = content as SectionContent<"contact">
      const b = ctx.business
      const phone = digits(b.phone)
      const items: string[] = [
        ...(b.phone ? [`Telefone: ${b.phone}`] : []),
        ...(b.email ? [`E-mail: ${b.email}`] : []),
        ...(b.address ? [`Endereço: ${b.address}`] : []),
      ]
      return section(ctx, kind, [
        n(ctx, "grid", {}, {
          style: { base: { columns: 1, gap: "8" }, lg: { columns: 2 } },
          children: [
            n(ctx, "stack", {}, {
              style: { base: { direction: "column", gap: "4" } },
              children: [
                h(c.heading),
                paragraph(ctx, c.text),
                ...(items.length > 0 ? [n(ctx, "list", { items, ordered: false, icon: "check" })] : []),
                ...(phone ? [n(ctx, "button", { label: "Falar no WhatsApp", href: `https://wa.me/${phone}`, variant: "primary" })] : []),
              ],
            }),
            ...(c.showForm
              ? [n(ctx, "form", { kind: "contact", fields: ["name", "email", "phone", "message"], submitLabel: "Enviar mensagem",
                  successMessage: "Mensagem enviada! Retornaremos em breve." }, { style: { base: { background: "surface", paddingX: "6", paddingY: "6", radius: "lg" } } })]
              : []),
          ],
        }),
      ])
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
  }, { style: { base: { background: "background", paddingX: "4", paddingY: "4", border: true } } })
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
  }, { style: { base: { background: "surface", paddingX: "4", paddingY: "12" } } })
}

export function composePage(ctx: ComposeContext, sections: SiteNode[]): SiteNode {
  return n(ctx, "page", {}, { children: sections })
}
