import { describe, expect, it } from "vitest"
import { contrastRatio } from "./color"
import { parseSiteDocument } from "./document"
import { walk, type SiteNode } from "./node"
import { applyVisualReference, parseVisualReference, templateFromReference, type VisualReference } from "./reference"
import { auditSiteDocument } from "./seo"
import { buildStarterSite, starterMediaRequest, type StarterLead } from "./starter"

const LEAD: StarterLead = {
  name: "Clínica Bem Estar",
  category: "Clínica",
  niche: "Clínica",
  phone_display: "(11) 98888-0000",
  email: "contato@bemestar.com.br",
  address: "Av. Paulista, 1000",
  city: "São Paulo",
  state: "SP",
  rating: 4.8,
  ratings_count: 80,
}

export const REFERENCE: VisualReference = {
  host: "exemplo.com.br",
  colors: {
    background: "#0b0b0c",
    surface: "#151517",
    text: "#f4f4f5",
    mutedText: "#a1a1aa",
    primary: "#d4ff3f",
    secondary: "#27272a",
    accent: "#7c3aed",
  },
  heading: "space-grotesk",
  body: "manrope",
  scale: "large",
  radius: "lg",
  shadows: "none",
  spacing: "relaxed",
  layout: { hero: "immersive", about: "image-right", features: "cards", cards: "flat", header: "dark", headings: "uppercase", rhythm: "uniform" },
  header: "centered",
  motion: { entrance: "blur", speed: "slow", hover: "zoom", hero: "parallax" },
  buttons: { shape: "pill", fill: "outline", text: "uppercase" },
  plan: { hero: "video", about: "overlap", services: "cards", benefits: "steps", gallery: "masonry", faq: "accordion", cta: "background", contact: "cards" },
  heroVideo: true,
  sections: { benefits: false, gallery: true, faq: false },
}

const kinds = (root: SiteNode) => {
  const out: string[] = []
  walk(root, (n) => {
    if (n.type === "section" && n.props.source) out.push(n.props.source.kind)
  })
  return out
}

describe("referência visual", () => {
  it("o schema aceita a referência e recusa valores fora do catálogo", () => {
    expect(parseVisualReference(REFERENCE)).not.toBeNull()
    expect(parseVisualReference({ ...REFERENCE, heading: "comic-sans" })).toBeNull()
    expect(parseVisualReference({ ...REFERENCE, plan: { ...REFERENCE.plan, hero: "<script>" } })).toBeNull()
    expect(parseVisualReference({ ...REFERENCE, css: "body{}" })).toBeNull()
  })

  it("o site usa o estilo da referência com os dados do cliente, válido e sem erro de auditoria", () => {
    const doc = buildStarterSite(LEAD, undefined, undefined, undefined, REFERENCE)
    const checked = parseSiteDocument(JSON.parse(JSON.stringify(doc)))
    expect(checked.ok).toBe(true)
    expect(auditSiteDocument(doc).issues.filter((i) => i.severity === "error")).toEqual([])
    expect(doc.theme.typography).toEqual({ heading: "space-grotesk", body: "manrope", scale: "large" })
    expect(doc.theme.motion).toEqual(REFERENCE.motion)
    expect(doc.theme.buttons).toEqual(REFERENCE.buttons)
    expect(doc.theme.layout?.headings).toBe("uppercase")
    expect(doc.theme.colors.background).toBe("#0b0b0c")
    expect(contrastRatio(doc.theme.colors.onPrimary, doc.theme.colors.primary)).toBeGreaterThanOrEqual(4.5)
    const header = doc.globals.header
    expect(header.type === "header" && header.props.variant).toBe("centered")
    expect(header.type === "header" && header.props.brand).toBe("Clínica Bem Estar")
    // Sem FAQ e sem "como funciona" na referência; sem fotos, sem galeria.
    const page = doc.pages[0]
    expect(page && kinds(page.root)).toEqual(["hero", "about", "services", "cta", "contact"])
    expect(header.type === "header" && header.props.links.map((l) => l.label)).not.toContain("Dúvidas")
  })

  it("sem foto, as seções que dependem de mídia têm alternativa", () => {
    const plan = templateFromReference(REFERENCE).plan
    expect(plan?.hero).toEqual(["immersive", "minimal"])
    expect(plan?.about).toEqual(["overlap", "editorial"])
    expect(plan?.cta).toEqual(["background", "centered"])
  })

  it("pede o vídeo ao banco de mídia quando a referência abre com vídeo", () => {
    expect(starterMediaRequest(LEAD, undefined, REFERENCE).videoQuery).toBeTruthy()
    expect(starterMediaRequest(LEAD, undefined, { ...REFERENCE, heroVideo: false }).videoQuery).toBeUndefined()
  })

  it("aplica a referência a um site já montado (geração por IA) sem mudar o conteúdo", () => {
    const original = buildStarterSite(LEAD, undefined, undefined, "editorial")
    const styled = applyVisualReference(original, REFERENCE)
    expect(parseSiteDocument(JSON.parse(JSON.stringify(styled))).ok).toBe(true)
    expect(auditSiteDocument(styled).issues.filter((i) => i.severity === "error")).toEqual([])
    expect(styled.theme.motion).toEqual(REFERENCE.motion)
    expect(styled.theme.typography.heading).toBe("space-grotesk")
    expect(styled.globals.header.type === "header" && styled.globals.header.props.variant).toBe("centered")
    const variants = (d: typeof styled) => {
      const out: Record<string, string> = {}
      const root = d.pages[0]?.root
      if (!root) return out
      walk(root, (n) => {
        if (n.type === "section" && n.props.source) out[n.props.source.kind] = n.props.source.variant
      })
      return out
    }
    expect(variants(styled)).toMatchObject({ hero: "minimal", services: "cards", faq: "accordion", contact: "cards" })
    const contents = (d: typeof styled) => d.pages[0]?.root.children?.map((n) => (n.type === "section" ? JSON.stringify(n.props.source?.content) : null))
    expect(contents(styled)).toEqual(contents(original))
  })
})
