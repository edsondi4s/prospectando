import type { SiteDocument, SitePage } from "./document"
import { normalizePage } from "./editor"
import { walk, type SiteNode } from "./node"
import { auditSiteDocument, type AuditResult } from "./seo"
import { sectionSource } from "./sections"
import type { SiteSettings } from "./site-settings"

/**
 * Correções automáticas de SEO (determinísticas, sem LLM e sem inventar fatos):
 * títulos e descrições a partir do conteúdo real da página, um único H1,
 * texto alternativo a partir da descrição da foto. O que não dá para corrigir
 * sem decisão humana (contraste, texto genérico) continua na auditoria.
 */

export interface SeoFix {
  rule: string
  page?: string | undefined
  message: string
}

const TITLE_MAX = 60
const DESC_MIN = 50
const DESC_MAX = 155

/** Corta no limite sem partir palavras. */
export function clampWords(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max + 1)
  const at = cut.lastIndexOf(" ")
  return (at > max * 0.6 ? cut.slice(0, at) : clean.slice(0, max)).replace(/[\s,;:–—-]+$/, "")
}

function locality(doc: SiteDocument): string {
  const b = doc.business
  return [b.city, b.state].filter(Boolean).join(" - ")
}

/** Título sugerido: "Página | Negócio" ou, na home, "Negócio — Categoria em Cidade". */
export function suggestTitle(doc: SiteDocument, page: SitePage): string {
  const b = doc.business
  if (page.path === "/") {
    const parts = [b.category, b.city].filter(Boolean)
    const extra = b.category && b.city ? `${b.category} em ${b.city}` : parts.join(" ")
    const full = extra ? `${b.name} — ${extra}` : b.name
    if (full.length <= TITLE_MAX) return full
    return clampWords(b.name, TITLE_MAX)
  }
  const full = `${page.title} | ${b.name}`
  return full.length <= TITLE_MAX ? full : clampWords(page.title, TITLE_MAX)
}

/** Textos da página, na ordem (fonte da descrição). */
function pageTexts(page: SitePage): string[] {
  const out: string[] = []
  for (const section of page.root.children ?? []) {
    const src = sectionSource(section)
    if (src) {
      const c = src.content as Record<string, unknown>
      for (const key of ["subheadline", "text", "intro"]) if (typeof c[key] === "string" && c[key]) out.push(c[key])
      if (Array.isArray(c.paragraphs)) out.push(...(c.paragraphs as string[]))
      continue
    }
    walk(section, (n: SiteNode) => {
      if (n.type === "text" && n.props.variant !== "eyebrow" && n.props.variant !== "label") {
        out.push(n.props.content.map((r) => r.text).join(""))
      }
    })
  }
  return out.filter((t) => t.trim().length >= 20)
}

/** Descrição sugerida a partir do texto real da página (50–155 caracteres). */
export function suggestDescription(doc: SiteDocument, page: SitePage): string {
  const where = locality(doc)
  const first = pageTexts(page)[0] ?? ""
  let desc = clampWords(first, DESC_MAX)
  if (desc.length < DESC_MIN) {
    const tail = [doc.business.name, doc.business.category, where].filter(Boolean).join(" · ")
    desc = clampWords(desc ? `${desc} ${tail}` : tail, DESC_MAX)
  }
  if (desc.length < DESC_MIN && doc.business.phone) desc = clampWords(`${desc}. Contato: ${doc.business.phone}`, DESC_MAX)
  return desc
}

/** Preenche alt vazio com a descrição da foto (placeholder) ou o nome do negócio. */
function fixAlts(node: SiteNode, fallback: string, onFix: () => void): SiteNode {
  const visit = (n: SiteNode): SiteNode => {
    if (n.type === "image" && n.props.alt.trim().length === 0) {
      onFix()
      const alt = n.props.source.kind === "placeholder" && n.props.source.description ? n.props.source.description : fallback
      return { ...n, props: { ...n.props, alt: alt.slice(0, 200) } }
    }
    if (n.type === "gallery" && n.props.images.some((i) => i.alt.trim().length === 0)) {
      onFix()
      return {
        ...n,
        props: {
          ...n.props,
          images: n.props.images.map((img, i) =>
            img.alt.trim()
              ? img
              : { ...img, alt: (img.source.kind === "placeholder" && img.source.description ? img.source.description : `${fallback} — foto ${String(i + 1)}`).slice(0, 200) },
          ),
        },
      }
    }
    return n.children ? ({ ...n, children: n.children.map(visit) } as SiteNode) : n
  }
  return visit(node)
}

/**
 * Aplica as correções automáticas e devolve o documento corrigido, a lista do
 * que mudou e a nova auditoria.
 */
export function autoFixSeo(doc: SiteDocument): { doc: SiteDocument; fixes: SeoFix[]; audit: AuditResult } {
  const fixes: SeoFix[] = []
  const usedTitles = new Set<string>()
  const pages = doc.pages.map((original) => {
    let page = normalizePage(doc, original)
    const h1Before = countH1(original)
    if (h1Before !== 1) fixes.push({ rule: "seo.single_h1", page: page.path, message: "Título principal (H1) ajustado para a primeira seção." })

    let { title, description } = page.seo
    if (title.length < 10 || title.length > TITLE_MAX || usedTitles.has(title.toLowerCase())) {
      const next = suggestTitle(doc, page)
      if (next !== title) {
        title = next
        fixes.push({ rule: "seo.title_length", page: page.path, message: `Título SEO: "${next}".` })
      }
    }
    usedTitles.add(title.toLowerCase())
    if (description.length < DESC_MIN || description.length > 160) {
      const next = suggestDescription(doc, page)
      if (next && next !== description) {
        description = next
        fixes.push({ rule: "seo.description_length", page: page.path, message: "Descrição SEO gerada a partir do texto da página." })
      }
    }
    let altFixed = false
    const root = fixAlts(page.root, doc.business.name, () => (altFixed = true))
    if (altFixed) fixes.push({ rule: "a11y.image_alt", page: page.path, message: "Texto alternativo preenchido nas imagens." })
    page = { ...page, root, seo: { ...page.seo, title, description } }
    return page
  })
  const next = { ...doc, pages }
  return { doc: next, fixes, audit: auditSiteDocument(next) }
}

function countH1(page: SitePage): number {
  let n = 0
  walk(page.root, (node) => {
    if (node.type === "heading" && node.props.level === 1) n++
  })
  return n
}

const LOCAL_BUSINESS_SCHEMA = "https://schema.org"

/**
 * JSON-LD LocalBusiness com os dados reais do negócio (somente os campos
 * presentes). Publicado no site quando `settings.seo.structuredData` é true.
 */
export function localBusinessJsonLd(doc: SiteDocument, settings: SiteSettings, siteUrl?: string): Record<string, unknown> {
  const b = doc.business
  const home = doc.pages.find((p) => p.path === "/")
  return {
    "@context": LOCAL_BUSINESS_SCHEMA,
    "@type": "LocalBusiness",
    name: settings.seo?.siteName ?? b.name,
    ...(home?.seo.description ? { description: home.seo.description } : {}),
    ...(siteUrl ? { url: siteUrl } : {}),
    ...(b.phone ? { telephone: b.phone } : {}),
    ...(b.email ? { email: b.email } : {}),
    ...(settings.seo?.ogImage ? { image: settings.seo.ogImage } : {}),
    ...(b.address || b.city
      ? {
          address: {
            "@type": "PostalAddress",
            ...(b.address ? { streetAddress: b.address } : {}),
            ...(b.city ? { addressLocality: b.city } : {}),
            ...(b.state ? { addressRegion: b.state } : {}),
            addressCountry: "BR",
          },
        }
      : {}),
  }
}

/** Serializa JSON-LD para um <script type="application/ld+json"> sem quebrar o HTML. */
export function jsonLdScriptContent(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
}
