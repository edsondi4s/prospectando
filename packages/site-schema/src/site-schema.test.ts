import { describe, expect, it } from "vitest"
import {
  auditSiteDocument,
  composeFooter,
  composeHeader,
  composePage,
  composeSection,
  contrastRatio,
  enforcePaletteContrast,
  hrefSchema,
  paletteContrastIssues,
  parseSiteDocument,
  resolveCta,
  type ComposeContext,
  type Palette,
} from "./index"

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("valor ausente no teste")
  return value
}

const counter = () => {
  let i = 0
  return () => `node-${String(++i).padStart(4, "0")}`
}

const palette: Palette = {
  background: "#ffffff",
  surface: "#f6f5f2",
  text: "#1c1917",
  mutedText: "#57534e",
  primary: "#9a3412",
  onPrimary: "#ffffff",
  secondary: "#fde68a",
  onSecondary: "#1c1917",
  accent: "#0f766e",
  border: "#e7e5e4",
}

function ctx(paths = ["/", "/contato"]): ComposeContext {
  return {
    business: { name: "Padaria Sol", phone: "(11) 99999-0001", email: "contato@padariasol.com.br", address: "Rua A, 10 — São Paulo" },
    rating: { value: 4.7, count: 120 },
    paths: new Set(paths),
    newId: counter(),
  }
}

function buildDocument() {
  const c = ctx()
  const home = composePage(c, [
    composeSection("hero", {
      eyebrow: "Padaria artesanal",
      headline: "Pão quentinho todos os dias",
      subheadline: "Fermentação natural e ingredientes selecionados no coração do bairro.",
      primaryCta: { label: "Fazer pedido", target: "whatsapp" },
      imageDescription: "Pães artesanais sobre bancada de madeira",
    }, c, true),
    composeSection("services", {
      heading: "O que fazemos",
      intro: "",
      items: [
        { title: "Pães de fermentação natural", description: "Receitas com longa fermentação.", icon: "leaf" },
        { title: "Encomendas para eventos", description: "Mesas de café e salgados sob encomenda.", icon: "calendar" },
      ],
    }, c),
  ])
  const contact = composePage(c, [
    composeSection("contact", { heading: "Fale com a gente", text: "Atendemos pedidos pelo WhatsApp e telefone.", showForm: true }, c, true),
  ])
  return {
    schemaVersion: 1,
    language: "pt-BR",
    business: c.business,
    theme: {
      colors: palette,
      typography: { heading: "playfair-display", body: "inter", scale: "normal" },
      radius: "md",
      spacing: "normal",
      shadows: "soft",
    },
    globals: {
      header: composeHeader(c, [{ label: "Início", href: "/" }, { label: "Contato", href: "/contato" }], { label: "Pedir", target: "whatsapp" }),
      footer: composeFooter(c, [{ label: "Contato", href: "/contato" }], "Pães artesanais desde a primeira fornada."),
    },
    pages: [
      { id: "page-home", path: "/", title: "Início", seo: { title: "Padaria Sol — pães artesanais em SP", description: "Padaria artesanal com fermentação natural, encomendas para eventos e entrega no bairro. Peça pelo WhatsApp." }, root: home },
      { id: "page-contato", path: "/contato", title: "Contato", seo: { title: "Contato — Padaria Sol", description: "Fale com a Padaria Sol pelo WhatsApp, telefone ou formulário. Atendemos encomendas e pedidos do dia." }, root: contact },
    ],
  }
}

describe("hrefSchema", () => {
  it("aceita links seguros e rejeita esquemas perigosos", () => {
    for (const ok of ["https://a.com/x", "mailto:a@b.com", "tel:+5511999990001", "/contato", "#servicos"]) {
      expect(hrefSchema.safeParse(ok).success, ok).toBe(true)
    }
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "//evil.com", "https://a.com/\"onmouseover=x", "ftp://x"]) {
      expect(hrefSchema.safeParse(bad).success, bad).toBe(false)
    }
  })
})

describe("cores", () => {
  it("calcula contraste WCAG", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0)
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5)
  })

  it("corrige paletas sem contraste suficiente", () => {
    const bad: Palette = { ...palette, text: "#dddddd", onPrimary: "#a0a0a0", primary: "#fafafa" }
    expect(paletteContrastIssues(bad).length).toBeGreaterThan(0)
    expect(paletteContrastIssues(enforcePaletteContrast(bad))).toEqual([])
  })
})

describe("composição e validação do documento", () => {
  it("documento composto é válido e sem erros de auditoria", () => {
    const parsed = parseSiteDocument(buildDocument())
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
    const audit = auditSiteDocument(parsed.document)
    expect(audit.issues.filter((i) => i.severity === "error")).toEqual([])
    expect(audit.score).toBeGreaterThanOrEqual(90)
  })

  it("CTA usa WhatsApp/telefone reais e cai para contato sem telefone", () => {
    const c = ctx()
    expect(resolveCta("whatsapp", c)).toBe("https://wa.me/5511999990001")
    expect(resolveCta("phone", c)).toBe("tel:+5511999990001")
    expect(resolveCta("services", c)).toBe("#servicos")
    expect(resolveCta("whatsapp", { ...c, business: { name: "X" } })).toBe("/contato")
  })

  it("rejeita ids duplicados, filhos em folhas, tipos fora do catálogo e falta da home", () => {
    const doc = buildDocument()
    const dup = structuredClone(doc)
    must(dup.pages[1]).root.id = must(dup.pages[0]).root.id
    expect(parseSiteDocument(dup).ok).toBe(false)

    const leafChildren = structuredClone(doc) as unknown as { pages: { root: { children: { children: unknown[]; type: string }[] } }[] }
    const firstSection = must(must(leafChildren.pages[0]).root.children[0])
    firstSection.type = "heading"
    expect(parseSiteDocument(leafChildren).ok).toBe(false)

    const script = structuredClone(doc) as unknown as { pages: { root: { children: unknown[] } }[] }
    must(script.pages[0]).root.children.push({ id: "evil-0001", type: "script", props: { code: "alert(1)" } })
    expect(parseSiteDocument(script).ok).toBe(false)

    const noHome = structuredClone(doc)
    noHome.pages = noHome.pages.filter((p) => p.path !== "/")
    const result = parseSiteDocument(noHome)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues.some((i) => i.message.includes("página inicial"))).toBe(true)
  })

  it("rejeita CSS livre e props desconhecidas", () => {
    const doc = buildDocument() as unknown as { pages: { root: { style?: unknown; props: Record<string, unknown> } }[] }
    const withCss = structuredClone(doc)
    must(withCss.pages[0]).root.style = { base: { css: "background:url(javascript:x)" } }
    expect(parseSiteDocument(withCss).ok).toBe(false)
    const withProp = structuredClone(doc)
    must(withProp.pages[0]).root.props = { onClick: "x" }
    expect(parseSiteDocument(withProp).ok).toBe(false)
  })

  it("auditoria aponta H1 ausente e contraste insuficiente", () => {
    const parsed = parseSiteDocument(buildDocument())
    if (!parsed.ok) throw new Error("documento base inválido")
    const doc = parsed.document
    must(doc.pages[1]).root.children = []
    doc.theme.colors.text = "#eeeeee"
    const rules = auditSiteDocument(doc).issues.map((i) => i.rule)
    expect(rules).toContain("seo.single_h1")
    expect(rules).toContain("a11y.contrast")
  })
})
