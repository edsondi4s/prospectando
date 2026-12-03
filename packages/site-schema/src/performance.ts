import type { SiteDocument } from "./document"
import { walk, type SiteNode } from "./node"
import type { SiteSettings } from "./site-settings"

/**
 * Análise de velocidade verificável no documento (sem renderizar): peso de
 * imagens, prioridade do LCP, vídeo, animações e tamanho das páginas. As
 * correções automáticas só mexem em ajustes técnicos, nunca no conteúdo.
 */

export type PerfSeverity = "error" | "warning" | "info"

export interface PerfIssue {
  rule: string
  severity: PerfSeverity
  message: string
  page?: string | undefined
  nodeId?: string | undefined
}

export interface PerfResult {
  score: number
  issues: PerfIssue[]
  stats: { pages: number; nodes: number; images: number; uploadedImages: number; animations: number; heroVideo: boolean }
}

const WEIGHT: Record<PerfSeverity, number> = { error: 15, warning: 6, info: 0 }
/** Largura máxima útil de uma imagem enviada (o site entrega até ~1600 px). */
export const MAX_ASSET_WIDTH = 2400
const MAX_NODES_PER_PAGE = 400
const MAX_ANIMATIONS_PER_PAGE = 24

interface ImgRef {
  node: SiteNode
  section: number
  kind: string
  width?: number | undefined
  priority: boolean
}

function imagesOf(page: SiteDocument["pages"][number]): ImgRef[] {
  const out: ImgRef[] = []
  ;(page.root.children ?? []).forEach((section, i) => {
    if (section.type === "section" && section.props.backdrop) {
      const img = section.props.backdrop.image
      out.push({ node: section, section: i, kind: img.kind, width: img.kind === "asset" ? img.width : undefined, priority: i === 0 })
    }
    walk(section, (n) => {
      if (n.type === "image") {
        const s = n.props.source
        out.push({ node: n, section: i, kind: s.kind, width: s.kind === "asset" ? s.width : undefined, priority: Boolean(n.props.priority) })
      } else if (n.type === "gallery") {
        for (const img of n.props.images) {
          out.push({ node: n, section: i, kind: img.source.kind, width: img.source.kind === "asset" ? img.source.width : undefined, priority: false })
        }
      }
    })
  })
  return out
}

export function analyzePerformance(doc: SiteDocument, settings: SiteSettings = {}): PerfResult {
  const issues: PerfIssue[] = []
  const reduceMotion = settings.performance?.reduceMotion === true
  let nodes = 0
  let images = 0
  let uploaded = 0
  let animations = 0
  let heroVideo = false

  for (const page of doc.pages) {
    const at = page.path
    let pageNodes = 0
    let pageAnimations = 0
    walk(page.root, (n) => {
      pageNodes++
      if (n.animation) pageAnimations++
      if (n.type === "section" && n.props.backdrop?.video) heroVideo = true
    })
    nodes += pageNodes
    animations += pageAnimations

    const imgs = imagesOf(page)
    images += imgs.length
    uploaded += imgs.filter((i) => i.kind === "asset").length

    const above = imgs.filter((i) => i.section === 0)
    const below = imgs.filter((i) => i.section > 0)
    if (above.length > 0 && !above.some((i) => i.priority)) {
      issues.push({ rule: "perf.lcp_priority", severity: "warning", page: at, message: "A imagem da abertura não está marcada como prioritária (atrasa o LCP)." })
    }
    for (const img of below.filter((i) => i.priority && i.node.type === "image")) {
      issues.push({ rule: "perf.priority_below_fold", severity: "warning", page: at, nodeId: img.node.id, message: "Imagem abaixo da dobra marcada como prioritária (disputa banda com a abertura)." })
    }
    for (const img of imgs.filter((i) => i.width !== undefined && i.width > MAX_ASSET_WIDTH)) {
      issues.push({ rule: "perf.image_oversized", severity: "warning", page: at, nodeId: img.node.id,
        message: `Imagem enviada com ${String(img.width)} px de largura; envie até ${String(MAX_ASSET_WIDTH)} px.` })
    }
    if (pageNodes > MAX_NODES_PER_PAGE) {
      issues.push({ rule: "perf.dom_size", severity: "warning", page: at, message: `Página com ${String(pageNodes)} elementos; acima de ${String(MAX_NODES_PER_PAGE)} o carregamento fica pesado.` })
    }
    if (!reduceMotion && pageAnimations > MAX_ANIMATIONS_PER_PAGE) {
      issues.push({ rule: "perf.animations", severity: "warning", page: at, message: `${String(pageAnimations)} animações de entrada na página; reduza para melhorar a resposta em celulares.` })
    }
    if (imgs.length > 24) {
      issues.push({ rule: "perf.image_count", severity: "warning", page: at, message: `${String(imgs.length)} imagens na página; considere dividir em mais páginas.` })
    }
  }

  if (heroVideo && settings.performance?.disableHeroVideo !== true) {
    issues.push({ rule: "perf.hero_video", severity: "info", message: "Vídeo na abertura: carregado só em telas grandes e sem economia de dados; a foto aparece antes." })
  }

  const score = Math.max(0, 100 - issues.reduce((s, i) => s + WEIGHT[i.severity], 0))
  return { score, issues, stats: { pages: doc.pages.length, nodes, images, uploadedImages: uploaded, animations, heroVideo } }
}

/**
 * Otimizações automáticas: apenas a primeira imagem da abertura com
 * prioridade e, se houver animações demais, remove as de elementos abaixo da
 * dobra além do limite.
 */
export function optimizePerformance(doc: SiteDocument, settings: SiteSettings = {}): { doc: SiteDocument; settings: SiteSettings; changes: string[] } {
  const changes: string[] = []
  let priorityChanged = false
  let animationsCut = 0

  const pages = doc.pages.map((page) => {
    let firstPriorityDone = false
    let animationBudget = MAX_ANIMATIONS_PER_PAGE
    const sections = (page.root.children ?? []).map((section, i) => {
      const visit = (n: SiteNode): SiteNode => {
        let node = n
        if (node.type === "image") {
          const want = i === 0 && !firstPriorityDone
          if (want) firstPriorityDone = true
          if (Boolean(node.props.priority) !== want) {
            priorityChanged = true
            const { priority: _drop, ...rest } = node.props
            node = { ...node, props: want ? { ...rest, priority: true } : rest }
          }
        }
        if (node.animation) {
          if (animationBudget > 0) animationBudget--
          else if (i > 0) {
            animationsCut++
            const { animation: _a, ...rest } = node
            node = rest as SiteNode
          }
        }
        return node.children ? ({ ...node, children: node.children.map(visit) } as SiteNode) : node
      }
      return visit(section)
    })
    return { ...page, root: { ...page.root, children: sections } as SiteNode }
  })

  if (priorityChanged) changes.push("Prioridade de carregamento ajustada: só a imagem da abertura carrega primeiro.")
  if (animationsCut > 0) changes.push(`${String(animationsCut)} animações removidas abaixo da dobra.`)
  return { doc: { ...doc, pages }, settings, changes }
}
