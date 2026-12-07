import { z } from "zod"
import { bestTextOn, enforcePaletteContrast } from "./color"
import type { SiteDocument } from "./document"
import { updateTheme } from "./editor"
import { HEADER_VARIANTS, type SiteNode } from "./node"
import { composeContextFor, recomposeSection, sectionSource } from "./sections"
import { SECTION_VARIANTS, type SectionKind, type SectionVariant } from "./section-content"
import type { StarterTemplate, StarterTemplatePlan } from "./starter-templates"
import {
  buttonsSchema,
  fontIdSchema,
  hexColorSchema,
  LAYOUT_OPTIONS,
  layoutSchema,
  lookSchema,
  motionSchema,
  radiusSchema,
  shadowSchema,
  type Layout,
  type Palette,
  type Theme,
} from "./tokens"

/**
 * Referência visual: o estilo de um site público indicado pelo usuário
 * (cores, fontes, menu, animações, efeitos e ordem das seções), traduzido
 * para os tokens do catálogo. Nada do conteúdo da referência entra aqui:
 * textos, fotos, logotipo e marca são sempre os do cliente. Por ser só um
 * conjunto de tokens validados, pode vir do navegador sem risco.
 */

const variantOf = <K extends SectionKind>(kind: K) =>
  z.enum(SECTION_VARIANTS[kind].map((v) => v.id) as [SectionVariant<K>, ...SectionVariant<K>[]])

export const referencePlanSchema = z
  .object({
    hero: variantOf("hero"),
    about: variantOf("about"),
    services: variantOf("services"),
    benefits: variantOf("benefits"),
    gallery: variantOf("gallery"),
    faq: variantOf("faq"),
    cta: variantOf("cta"),
    contact: variantOf("contact"),
  })
  .strict()
export type ReferencePlan = z.infer<typeof referencePlanSchema>

export const visualReferenceSchema = z
  .object({
    /** Só o host, para mostrar de onde veio o estilo. */
    host: z.string().regex(/^[a-z0-9.-]{1,253}$/i),
    colors: z
      .object({
        background: hexColorSchema,
        surface: hexColorSchema,
        text: hexColorSchema,
        mutedText: hexColorSchema,
        primary: hexColorSchema,
        secondary: hexColorSchema,
        accent: hexColorSchema,
      })
      .strict(),
    heading: fontIdSchema,
    body: fontIdSchema,
    scale: z.enum(["compact", "normal", "large"]),
    radius: radiusSchema,
    shadows: shadowSchema,
    spacing: z.enum(["compact", "normal", "relaxed"]),
    layout: layoutSchema,
    header: z.enum(HEADER_VARIANTS),
    motion: motionSchema,
    buttons: buttonsSchema,
    /** Estilo dos elementos (rótulos, cards, botões, textura, rolagem). Opcional em referências antigas. */
    look: lookSchema.optional(),
    /** A referência tem uma faixa de palavras em movimento (ticker/marquee). */
    ticker: variantOf("ticker").optional(),
    plan: referencePlanSchema,
    /** A abertura da referência usa vídeo de fundo. */
    heroVideo: z.boolean(),
    /** Seções opcionais presentes na referência. */
    sections: z.object({ benefits: z.boolean(), gallery: z.boolean(), faq: z.boolean() }).strict(),
  })
  .strict()
export type VisualReference = z.infer<typeof visualReferenceSchema>

/** Modelos que precisam de foto/vídeo e a alternativa sem mídia (sem buraco no layout). */
const HERO_NEEDS_MEDIA = new Set<SectionVariant<"hero">>(["split", "split-reverse", "centered", "immersive", "background-center", "video", "overlap", "panel"])
const ABOUT_NEEDS_MEDIA = new Set<SectionVariant<"about">>(["image-left", "image-right", "image-top", "background", "overlap"])

function heroPlan(v: SectionVariant<"hero">): StarterTemplatePlan["hero"] {
  if (!HERO_NEEDS_MEDIA.has(v)) return [v, v]
  // Sem foto: abertura tipográfica (ou faixa de cor quando a referência usa a cor da marca).
  return [v === "video" ? "immersive" : v, v === "panel" ? "banner" : "minimal"]
}

function aboutPlan(v: SectionVariant<"about">): StarterTemplatePlan["about"] {
  return ABOUT_NEEDS_MEDIA.has(v) ? [v, "editorial"] : [v, v]
}

function ctaPlan(v: SectionVariant<"cta">): StarterTemplatePlan["cta"] {
  return v === "background" ? [v, "centered"] : [v, v]
}

/** Opção de layout do hero mais próxima do modelo da seção (usada por quem lê `layout`). */
export function layoutHeroFor(v: SectionVariant<"hero">): Layout["hero"] {
  const direct = (LAYOUT_OPTIONS.hero as readonly string[]).includes(v)
  if (direct) return v as Layout["hero"]
  if (v === "video" || v === "background-center" || v === "overlap") return "immersive"
  if (v === "panel") return "split"
  return "centered"
}

/** Mistura `a` sobre `b` (peso de `a` entre 0 e 1), em #rrggbb. */
export function mixHex(a: string, b: string, weight: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) * weight + ch(b, i) * (1 - weight)).toString(16).padStart(2, "0")).join("")}`
}

/** Modelo de site (como os da galeria) a partir da referência. */
export function templateFromReference(ref: VisualReference): StarterTemplate {
  return {
    id: "referencia",
    label: `Estilo de ${ref.host}`,
    description: "Cores, fontes, menu, animações e ordem das seções inspirados no site de referência, com os dados do cliente.",
    tags: ["Referência"],
    seed: {
      colors: {
        ...ref.colors,
        border: mixHex(ref.colors.text, ref.colors.background, 0.14),
        onPrimary: bestTextOn(ref.colors.primary),
        onSecondary: bestTextOn(ref.colors.secondary),
      },
      heading: ref.heading,
      body: ref.body,
      radius: ref.radius,
      shadows: ref.shadows,
      spacing: ref.spacing,
    },
    scale: ref.scale,
    layout: {
      hero: ref.layout.hero,
      about: ref.layout.about,
      features: ref.layout.features,
      cards: ref.layout.cards,
      header: ref.layout.header,
      rhythm: ref.layout.rhythm,
    },
    plan: {
      hero: heroPlan(ref.plan.hero),
      heroVideo: ref.heroVideo,
      about: aboutPlan(ref.plan.about),
      services: ref.plan.services,
      benefits: ref.plan.benefits,
      gallery: ref.plan.gallery,
      faq: ref.plan.faq,
      cta: ctaPlan(ref.plan.cta),
      contact: ref.plan.contact,
    },
    header: ref.header,
    motion: ref.motion,
    buttons: ref.buttons,
    ...(ref.look ? { look: ref.look } : {}),
    ...(ref.ticker ? { ticker: ref.ticker } : {}),
  }
}

export function parseVisualReference(input: unknown): VisualReference | null {
  const r = visualReferenceSchema.safeParse(input)
  return r.success ? r.data : null
}

/**
 * Aplica a referência a um documento já montado (ex.: gerado pela IA): tema
 * (cores, fontes, forma, animações, botões), disposição do menu e o modelo de
 * cada seção. O conteúdo (textos, fotos, contatos) não muda.
 */
export function applyVisualReference(doc: SiteDocument, ref: VisualReference): SiteDocument {
  const template = templateFromReference(ref)
  const seed = template.seed
  const plan = template.plan
  if (!seed || !plan) return doc
  const theme: Theme = {
    colors: enforcePaletteContrast(seed.colors as Palette),
    typography: { heading: ref.heading, body: ref.body, scale: ref.scale },
    radius: ref.radius,
    spacing: ref.spacing,
    shadows: ref.shadows,
    layout: ref.layout,
    motion: ref.motion,
    buttons: ref.buttons,
    ...(ref.look ? { look: ref.look } : {}),
  }
  const themed = updateTheme(doc, theme)
  const ctx = composeContextFor(themed)
  const variantFor = (node: SiteNode): string | undefined => {
    const src = sectionSource(node)
    if (!src) return undefined
    const hasMedia = Boolean(src.media && (Object.keys(src.media.images).length > 0 || src.media.heroVideo))
    switch (src.kind) {
      case "hero":
        return ref.heroVideo && src.media?.heroVideo ? "video" : hasMedia ? plan.hero[0] : plan.hero[1]
      case "about":
        return hasMedia ? plan.about[0] : plan.about[1]
      case "cta":
        return hasMedia || src.media?.ctaImage ? plan.cta[0] : plan.cta[1]
      case "services":
      case "benefits":
      case "gallery":
      case "faq":
      case "contact":
        return plan[src.kind]
      default:
        return undefined
    }
  }
  const pages = themed.pages.map((page) => {
    // O H1 fica na primeira seção com título (a faixa animada não tem).
    const first = Math.max(0, page.root.children?.findIndex((s) => sectionSource(s)?.kind !== "ticker") ?? 0)
    const children = page.root.children?.map((node, i) => {
      const variant = variantFor(node)
      return variant ? recomposeSection(node, ctx, i === first, { variant }) : node
    })
    return children ? { ...page, root: { ...page.root, children } as SiteNode } : page
  })
  const header = themed.globals.header
  const withVariant = header.type === "header" ? ({ ...header, props: { ...header.props, variant: ref.header } } as SiteNode) : header
  return { ...themed, pages, globals: { ...themed.globals, header: withVariant } }
}
