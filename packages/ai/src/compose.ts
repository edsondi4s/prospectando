import { z } from "zod"
import {
  auditSiteDocument,
  composeFooter,
  defaultFooterTone,
  composeHeader,
  composePage,
  composeSection,
  defaultIdFactory,
  enforcePaletteContrast,
  parseSiteDocument,
  SCHEMA_VERSION,
  type AuditResult,
  type ComposeContext,
  type CtaTarget,
  type MediaLibrary,
  type NavLink,
  type SectionContent,
  type SectionKind,
  type SiteDocument,
} from "@leadstudio/site-schema"
import { GenerationError } from "./errors"
import type { MediaRequest } from "./media"
import { requireState } from "./prompts/shared"
import type { PipelineState } from "./steps"

const clip = (v: string | null | undefined, max: number) => {
  const t = v?.trim()
  return t ? t.slice(0, max) : undefined
}

function businessFrom(state: PipelineState): SiteDocument["business"] {
  const l = state.lead
  const email = z.email().max(254).safeParse(l.email?.trim())
  const business: SiteDocument["business"] = { name: l.name.trim().slice(0, 120) }
  const category = clip(l.category, 120)
  const phone = clip(l.phone_display, 40)
  const address = clip(l.address, 400)
  const city = clip(l.city, 120)
  const st = clip(l.state, 80)
  if (category) business.category = category
  if (phone) business.phone = phone
  if (email.success) business.email = email.data
  if (address) business.address = address
  if (city) business.city = city
  if (st) business.state = st
  return business
}

/**
 * Imagens que o documento vai pedir, em ordem de importância: hero e "sobre"
 * de cada página primeiro, depois a galeria. O vídeo só é buscado para o hero
 * imersivo.
 */
export function mediaRequestFor(state: PipelineState): MediaRequest {
  const copy = requireState(state, "copywriting")
  const visual = requireState(state, "visual_identity")
  const primary: string[] = []
  const secondary: string[] = []
  for (const page of copy.pages) {
    for (const section of page.sections) {
      const content = section.content as { imageDescription?: unknown; images?: unknown }
      if (typeof content.imageDescription === "string") primary.push(content.imageDescription)
      if (Array.isArray(content.images)) {
        for (const img of content.images as { description?: unknown }[]) if (typeof img.description === "string") secondary.push(img.description)
      }
    }
  }
  return {
    descriptions: [...primary, ...secondary],
    keywords: visual.imagery?.keywords ?? [],
    videoQuery: visual.layout?.hero === "immersive" ? (visual.imagery?.videoQuery ?? visual.imagery?.keywords[0]) : undefined,
    segment: state.segment?.segment,
  }
}

/**
 * Etapa 8 (determinística): monta o SiteDocument a partir das saídas das
 * etapas de LLM e dos dados REAIS do lead (contato, avaliação). Corrige o
 * contraste da paleta e troca CTAs cujo destino não existe.
 */
export function composeDocument(state: PipelineState, newId: () => string = defaultIdFactory(), media?: MediaLibrary): SiteDocument {
  const plan = requireState(state, "site_plan")
  const copy = requireState(state, "copywriting")
  const visual = requireState(state, "visual_identity")

  const business = businessFrom(state)
  const paths = new Set(copy.pages.map((p) => p.path))
  const hasPhone = Boolean(business.phone && business.phone.replace(/\D/g, "").length >= 10)
  const l = state.lead
  const ctx: ComposeContext = {
    business,
    rating: l.rating != null && l.ratings_count != null && l.ratings_count > 0 ? { value: l.rating, count: l.ratings_count } : undefined,
    paths,
    newId,
    layout: visual.layout,
    spacing: visual.spacing,
    shadows: visual.shadows,
    media,
  }

  /** Destino válido para um CTA exibido em `pageKinds` (seções da página atual). */
  const safeTarget = (target: CtaTarget, pageKinds: ReadonlySet<SectionKind> | null): CtaTarget => {
    if ((target === "whatsapp" || target === "phone") && !hasPhone) return "contact"
    if (target === "services" && !paths.has("/servicos") && !pageKinds?.has("services")) return "contact"
    return target
  }

  const pages = copy.pages.map((page) => {
    const kinds = new Set(page.sections.map((s) => s.kind))
    const sections = page.sections.map((section, i) => {
      const content = structuredClone(section.content) as Record<string, unknown>
      for (const key of ["primaryCta", "cta"]) {
        const cta = content[key] as { target: CtaTarget } | undefined
        if (cta && typeof cta === "object") cta.target = safeTarget(cta.target, kinds)
      }
      return composeSection(section.kind, content as SectionContent<SectionKind>, ctx, i === 0)
    })
    const title = plan.pages.find((p) => p.path === page.path)?.title ?? page.seo.title
    return {
      id: `p${newId()}`.slice(0, 40),
      path: page.path,
      title: title.slice(0, 120),
      seo: { title: page.seo.title, description: page.seo.description },
      root: composePage(ctx, sections),
    }
  })

  const nav: NavLink[] = plan.navigation.filter((n) => paths.has(n.path)).map((n) => ({ label: n.label, href: n.path }))
  const headerCta = { label: copy.headerCta.label, target: safeTarget(copy.headerCta.target, null) }

  const colors = enforcePaletteContrast(visual.colors)
  return {
    schemaVersion: SCHEMA_VERSION,
    language: plan.language,
    business,
    theme: {
      colors,
      typography: visual.typography,
      radius: visual.radius,
      spacing: visual.spacing,
      shadows: visual.shadows,
      ...(visual.layout ? { layout: visual.layout } : {}),
    },
    globals: {
      header: composeHeader(ctx, nav, headerCta),
      footer: composeFooter(ctx, nav, copy.footerTagline, defaultFooterTone(colors)),
    },
    pages,
  }
}

/**
 * Etapa 9 (determinística): valida o documento contra o schema e audita
 * SEO/acessibilidade. Erros de auditoria bloqueiam a conclusão.
 */
export function validateDocument(candidate: unknown): { document: SiteDocument; audit: AuditResult } {
  const parsed = parseSiteDocument(candidate)
  if (!parsed.ok) {
    const detail = parsed.issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`).join("; ")
    throw new GenerationError("validation_failed", `Documento inválido: ${detail}`)
  }
  const audit = auditSiteDocument(parsed.document)
  const errors = audit.issues.filter((i) => i.severity === "error")
  if (errors.length > 0) {
    throw new GenerationError("validation_failed", `Auditoria reprovou: ${errors.map((e) => e.message).slice(0, 5).join("; ")}`)
  }
  return { document: parsed.document, audit }
}
