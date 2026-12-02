import { paletteContrastIssues } from "./color"
import { lintCopy, type CopyLintIssue } from "./copy-lint"
import type { SiteDocument } from "./document"
import { walk, type SiteNode } from "./node"

export type AuditSeverity = "error" | "warning"

export interface AuditIssue {
  rule: string
  severity: AuditSeverity
  message: string
  page?: string | undefined
  nodeId?: string | undefined
}

export interface AuditResult {
  score: number
  issues: AuditIssue[]
}

const WEIGHT: Record<AuditSeverity, number> = { error: 15, warning: 4 }

/**
 * Regras de SEO e acessibilidade verificáveis no documento (sem renderizar).
 * Erros bloqueiam a conclusão da geração; avisos apenas reduzem o score.
 */
export function auditSiteDocument(doc: SiteDocument): AuditResult {
  const issues: AuditIssue[] = []
  const titles = new Map<string, string>()

  for (const page of doc.pages) {
    const at = page.path
    const { title, description } = page.seo
    if (title.length < 10 || title.length > 60) {
      issues.push({ rule: "seo.title_length", severity: title.length === 0 ? "error" : "warning", page: at,
        message: `Título SEO com ${title.length} caracteres (recomendado 10–60).` })
    }
    if (description.length < 50 || description.length > 160) {
      issues.push({ rule: "seo.description_length", severity: description.length === 0 ? "error" : "warning", page: at,
        message: `Descrição SEO com ${description.length} caracteres (recomendado 50–160).` })
    }
    const dup = titles.get(title.toLowerCase())
    if (dup) {
      issues.push({ rule: "seo.duplicate_title", severity: "warning", page: at, message: `Título SEO igual ao de ${dup}.` })
    }
    titles.set(title.toLowerCase(), at)

    const headings: { level: number; id: string }[] = []
    walk(page.root, (n: SiteNode) => {
      if (n.type === "heading") headings.push({ level: n.props.level, id: n.id })
      // Escrita (avisos): caixa alta, rótulos de ação vagos e enfeites de template.
      const copy = (text: string, role: "heading" | "action") =>
        lintCopy(text, role).forEach((c: CopyLintIssue) => issues.push({ rule: c.rule, severity: "warning", page: at, nodeId: n.id, message: c.message }))
      if (n.type === "heading") copy(n.props.text, "heading")
      if (n.type === "button") copy(n.props.label, "action")
      if (n.type === "header" && n.props.cta) copy(n.props.cta.label, "action")
      if (n.type === "image" && n.props.alt.length === 0) {
        issues.push({ rule: "a11y.image_alt", severity: "error", page: at, nodeId: n.id, message: "Imagem sem texto alternativo." })
      }
      if (n.type === "gallery") {
        n.props.images.forEach((img) => {
          if (img.alt.length === 0) {
            issues.push({ rule: "a11y.image_alt", severity: "error", page: at, nodeId: n.id, message: "Imagem da galeria sem texto alternativo." })
          }
        })
      }
    })
    const h1 = headings.filter((h) => h.level === 1).length
    if (h1 !== 1) {
      issues.push({ rule: "seo.single_h1", severity: "error", page: at, message: `A página deve ter exatamente um título principal (H1); encontrado(s): ${h1}.` })
    }
    for (const [i, cur] of headings.entries()) {
      const prev = headings[i - 1]
      if (prev && cur.level > prev.level + 1) {
        issues.push({ rule: "a11y.heading_order", severity: "warning", page: at, nodeId: cur.id,
          message: `Hierarquia de títulos pula de H${prev.level} para H${cur.level}.` })
      }
    }
  }

  for (const c of paletteContrastIssues(doc.theme.colors)) {
    issues.push({ rule: "a11y.contrast", severity: "error",
      message: `Contraste insuficiente entre ${c.pair[0]} e ${c.pair[1]}: ${c.ratio.toFixed(2)} (mínimo ${c.min}).` })
  }

  const score = Math.max(0, 100 - issues.reduce((sum, i) => sum + WEIGHT[i.severity], 0))
  return { score, issues }
}
