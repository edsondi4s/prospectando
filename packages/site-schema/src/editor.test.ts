import { describe, expect, it } from "vitest"
import { parseSiteDocument, type SiteDocument } from "./document"
import {
  defaultSectionContent,
  duplicateSection,
  insertSection,
  moveSection,
  normalizePage,
  removeSection,
  setSectionMediaExtra,
  setSectionPhoto,
  updateSection,
  updateTheme,
  addPage,
  removePage,
  updateLegacySectionStyle,
  setFooterTone,
  setLogo,
  updateFooter,
  updateHeader,
} from "./editor"
import type { Photo } from "./media"
import { walk, type PropsOf, type SiteNode } from "./node"
import { optimizePerformance, analyzePerformance } from "./performance"
import { auditSiteDocument } from "./seo"
import { autoFixSeo, clampWords, jsonLdScriptContent, localBusinessJsonLd } from "./seo-fix"
import { footerToneOf, SECTION_KINDS, SECTION_VARIANTS, sectionSource, type SectionContent } from "./sections"
import {
  customScriptInputSchema,
  INTEGRATION_PROVIDERS,
  INTEGRATION_CATALOG,
  parseSiteSettings,
  trackingSnippet,
  undeclaredOrigins,
  validIntegrationId,
} from "./site-settings"
import { buildStarterSite } from "./starter"

const LEAD = { name: "Padaria Sol", category: "Padaria", phone_display: "(85) 99999-0000", city: "Fortaleza", state: "CE" }

function fresh(): SiteDocument {
  return buildStarterSite(LEAD)
}

function home(doc: SiteDocument) {
  const page = doc.pages[0]
  if (!page) throw new Error("sem página")
  return page
}

function sections(doc: SiteDocument): SiteNode[] {
  return home(doc).root.children ?? []
}

function h1s(doc: SiteDocument): number {
  let n = 0
  walk(home(doc).root, (node) => {
    if (node.type === "heading" && node.props.level === 1) n++
  })
  return n
}

function valid(doc: SiteDocument) {
  const parsed = parseSiteDocument(JSON.parse(JSON.stringify(doc)))
  expect(parsed.ok, JSON.stringify(parsed.ok ? null : parsed.issues)).toBe(true)
}

const PHOTO: Photo = {
  kind: "asset",
  assetId: "6f1f7a8e-3b7a-4c55-9a51-0d1e2f3a4b5c",
  path: "org/6f1f7a8e-3b7a-4c55-9a51-0d1e2f3a4b5c/prototypes/6f1f7a8e-3b7a-4c55-9a51-0d1e2f3a4b5c/6f1f7a8e-3b7a-4c55-9a51-0d1e2f3a4b5c.webp",
  width: 1600,
  height: 1067,
}

describe("modelos de seção", () => {
  it("todo modelo de todo tipo gera documento válido, com H1 único e sem erro de auditoria", () => {
    const base = fresh()
    const pageId = home(base).id
    for (const kind of SECTION_KINDS) {
      for (const variant of SECTION_VARIANTS[kind]) {
        const { doc, sectionId } = insertSection(base, pageId, 1, kind, { variant: variant.id })
        expect(sectionId).toBeTruthy()
        valid(doc)
        expect(h1s(doc), `${kind}/${variant.id}`).toBe(1)
        expect(auditSiteDocument(doc).issues.filter((i) => i.severity === "error"), `${kind}/${variant.id}`).toEqual([])
        const node = sections(doc)[1]
        expect(node && sectionSource(node)?.variant).toBe(variant.id)
      }
    }
  })

  it("cada modelo tem estrutura própria (não é só troca de rótulo)", () => {
    const base = fresh()
    const pageId = home(base).id
    const shape = (node: SiteNode): unknown => ({
      t: node.type,
      s: node.style ?? null,
      x:
        node.type === "section"
          ? (node.props.backdrop?.overlay ?? null)
          : node.type === "gallery" || node.type === "grid"
            ? (node.props.layout ?? null)
            : node.type === "marquee"
              ? (node.props.look ?? null)
              : node.type === "stack"
                ? (node.props.sticky ?? null)
                : null,
      c: (node.children ?? []).map(shape),
    })
    for (const kind of SECTION_KINDS) {
      const seen = new Map<string, string>()
      for (const variant of SECTION_VARIANTS[kind]) {
        const node = sections(insertSection(base, pageId, 1, kind, { variant: variant.id }).doc)[1]
        if (!node) throw new Error()
        const key = JSON.stringify(shape(node))
        expect(seen.get(key), `${kind}/${variant.id} repete a estrutura de outro modelo`).toBeUndefined()
        seen.set(key, variant.id)
      }
    }
  })

  it("todo modelo funciona como primeira seção (H1) e com fotos e vídeo reais", () => {
    const base = fresh()
    const pageId = home(base).id
    const video = {
      provider: "pexels" as const,
      url: "https://videos.pexels.com/video-files/123/123-hd_1920_1080_25fps.mp4",
      width: 1920,
      height: 1080,
      poster: { kind: "stock" as const, provider: "pexels" as const, url: "https://images.pexels.com/photos/1/pexels-photo-1.jpeg", width: 1920, height: 1080, credit: { name: "Autor", url: "https://www.pexels.com/@autor" } },
      credit: { name: "Autor", url: "https://www.pexels.com/@autor" },
    }
    for (const kind of SECTION_KINDS) {
      for (const variant of SECTION_VARIANTS[kind]) {
        const inserted = insertSection(base, pageId, 0, kind, { variant: variant.id })
        let doc = inserted.doc
        const id = inserted.sectionId ?? ""
        const src = sectionSource(sections(doc)[0] as SiteNode)
        const content = src?.content as { imageDescription?: string; images?: { description: string }[] }
        for (const slot of [content.imageDescription, ...(content.images ?? []).map((i) => i.description)]) {
          if (slot) doc = setSectionPhoto(doc, pageId, id, slot, PHOTO)
        }
        if (kind === "cta") doc = setSectionMediaExtra(doc, pageId, id, { ctaImage: PHOTO })
        if (kind === "hero") doc = setSectionMediaExtra(doc, pageId, id, { heroVideo: video })
        valid(doc)
        expect(h1s(doc), `${kind}/${variant.id}`).toBe(1)
        expect(auditSiteDocument(doc).issues.filter((i) => i.severity === "error"), `${kind}/${variant.id}`).toEqual([])
      }
    }
    // Vídeo só aparece nos modelos de fundo que o usam.
    const withVideo = (variant: string) => {
      const { doc, sectionId } = insertSection(base, pageId, 0, "hero", { variant })
      const next = setSectionMediaExtra(doc, pageId, sectionId ?? "", { heroVideo: video })
      const s = sections(next)[0]
      return s?.type === "section" ? Boolean(s.props.backdrop?.video) : false
    }
    expect(withVideo("video")).toBe(true)
    expect(withVideo("background-center")).toBe(false)
    expect(withVideo("split")).toBe(false)
  })

  it("trocar o modelo mantém o id e o conteúdo da seção", () => {
    const doc = fresh()
    const s = sections(doc)[1]
    if (!s) throw new Error()
    const src = sectionSource(s)
    if (!src) throw new Error("seção sem origem")
    const other = SECTION_VARIANTS[src.kind].find((v) => v.id !== src.variant)?.id
    const next = updateSection(doc, home(doc).id, s.id, { variant: other })
    const after = sections(next)[1]
    expect(after?.id).toBe(s.id)
    expect(after && sectionSource(after)?.variant).toBe(other)
    expect(after && sectionSource(after)?.content).toEqual(src.content)
    valid(next)
  })

  it("editar o conteúdo valida pelo schema do tipo", () => {
    const doc = fresh()
    const s = sections(doc)[0]
    if (!s) throw new Error()
    const src = sectionSource(s)
    if (src?.kind !== "hero") throw new Error("primeira seção deveria ser a abertura")
    const content = { ...(src.content as SectionContent<"hero">), headline: "Pão quentinho toda manhã" }
    const next = updateSection(doc, home(doc).id, s.id, { content })
    expect(JSON.stringify(sections(next)[0])).toContain("Pão quentinho toda manhã")
    expect(() => updateSection(doc, home(doc).id, s.id, { content: { ...content, headline: "" } })).toThrow()
  })
})

describe("operações do documento", () => {
  it("mover, duplicar e remover mantêm um único H1 na primeira seção", () => {
    let doc = fresh()
    const pageId = home(doc).id
    const [first, second] = sections(doc)
    if (!first || !second) throw new Error()
    doc = moveSection(doc, pageId, second.id, -1)
    expect(sections(doc)[0]?.id).toBe(second.id)
    expect(h1s(doc)).toBe(1)
    doc = duplicateSection(doc, pageId, second.id)
    expect(sections(doc)).toHaveLength(sections(fresh()).length + 1)
    expect(new Set(sections(doc).map((s) => s.id)).size).toBe(sections(doc).length)
    expect(h1s(doc)).toBe(1)
    doc = removeSection(doc, pageId, sections(doc)[0]?.id ?? "")
    expect(h1s(doc)).toBe(1)
    valid(doc)
  })

  it("não remove a última seção da página", () => {
    let doc = fresh()
    const pageId = home(doc).id
    for (const s of sections(doc).slice(1)) doc = removeSection(doc, pageId, s.id)
    const only = sections(doc)[0]
    expect(sections(removeSection(doc, pageId, only?.id ?? ""))).toHaveLength(1)
  })

  it("normaliza seções antigas (sem origem) promovendo/rebaixando títulos", () => {
    const doc = fresh()
    const page = home(doc)
    const legacy = sections(doc).map((s) => {
      if (s.type !== "section") return s
      const { source: _s, ...props } = s.props
      return { ...s, props } as SiteNode
    })
    const swapped = { ...page, root: { ...page.root, children: [legacy[1], legacy[0], ...legacy.slice(2)] } as SiteNode }
    const fixed = normalizePage(doc, swapped)
    const next = { ...doc, pages: [fixed, ...doc.pages.slice(1)] }
    expect(h1s(next)).toBe(1)
  })

  it("foto enviada substitui a imagem e acompanha a descrição editada", () => {
    let doc = fresh()
    const pageId = home(doc).id
    const hero = sections(doc)[0]
    const src = hero ? sectionSource(hero) : null
    if (!hero || src?.kind !== "hero") throw new Error()
    const slot = (src.content as SectionContent<"hero">).imageDescription
    doc = setSectionPhoto(doc, pageId, hero.id, slot, PHOTO)
    expect(JSON.stringify(sections(doc)[0])).toContain(PHOTO.path)
    doc = updateSection(doc, pageId, hero.id, { content: { ...(src.content as SectionContent<"hero">), imageDescription: "Vitrine com pães" } })
    const after = sections(doc)[0]
    expect(after && sectionSource(after)?.media?.images["Vitrine com pães"]).toEqual(PHOTO)
    valid(doc)
  })

  it("ocultar no celular/computador gera estilos por breakpoint", () => {
    let doc = fresh()
    const pageId = home(doc).id
    const s = sections(doc)[2]
    if (!s) throw new Error()
    doc = updateSection(doc, pageId, s.id, { options: { hideOnMobile: true } })
    const node = sections(doc)[2]
    expect(node?.style?.base.hidden).toBe(true)
    expect(node?.style?.md?.hidden).toBe(true)
    expect(node?.style?.lg?.hidden).toBe(false)
    doc = updateSection(doc, pageId, s.id, { options: { hideOnDesktop: true } })
    expect(sections(doc)[2]?.style?.lg?.hidden).toBe(true)
    expect(sections(doc)[2]?.style?.base.hidden).toBeFalsy()
    const legacy = updateLegacySectionStyle(doc, pageId, s.id, { hideOnMobile: true, background: "surface" })
    expect(sections(legacy)[2]?.style?.base.background).toBe("surface")
  })

  it("trocar o layout do tema remonta as seções; trocar cores não", () => {
    const doc = fresh()
    const layout = doc.theme.layout
    if (!layout) throw new Error()
    const colorOnly = updateTheme(doc, { ...doc.theme, colors: { ...doc.theme.colors, primary: "#123456" } })
    expect(colorOnly.pages).toBe(doc.pages)
    const relaid = updateTheme(doc, { ...doc.theme, layout: { ...layout, header: "brand", features: "rows" } })
    expect(relaid.globals.header.style?.base.background).toBe("primary")
    expect(relaid.pages).not.toBe(doc.pages)
    valid(relaid)
  })

  it("adiciona e remove páginas com link no menu", () => {
    const { doc, pageId } = addPage(fresh(), { title: "Cardápio", path: "/cardapio" })
    valid(doc)
    const header = doc.globals.header
    expect(header.type === "header" && header.props.links.some((l) => l.href === "/cardapio")).toBe(true)
    const removed = removePage(doc, pageId)
    expect(removed.pages.some((p) => p.id === pageId)).toBe(false)
    const h = removed.globals.header
    expect(h.type === "header" && h.props.links.some((l) => l.href === "/cardapio")).toBe(false)
    expect(removePage(doc, home(doc).id).pages).toHaveLength(doc.pages.length)
  })

  it("conteúdo padrão de cada tipo é válido", () => {
    for (const kind of SECTION_KINDS) expect(() => defaultSectionContent(kind, fresh().business)).not.toThrow()
  })
})

describe("SEO automático", () => {
  it("corrige título, descrição, H1 e texto alternativo sem inventar dados", () => {
    const doc = fresh()
    const page = home(doc)
    const broken: SiteDocument = {
      ...doc,
      pages: [{ ...page, seo: { title: "x", description: "" } }, ...doc.pages.slice(1)],
    }
    expect(auditSiteDocument(broken).issues.some((i) => i.rule === "seo.title_length")).toBe(true)
    const { doc: fixed, fixes, audit } = autoFixSeo(broken)
    expect(fixes.map((f) => f.rule)).toEqual(expect.arrayContaining(["seo.title_length", "seo.description_length"]))
    expect(home(fixed).seo.title).toBe("Padaria Sol — Padaria em Fortaleza")
    expect(home(fixed).seo.description.length).toBeGreaterThanOrEqual(50)
    expect(home(fixed).seo.description.length).toBeLessThanOrEqual(155)
    expect(audit.issues.filter((i) => i.rule.startsWith("seo."))).toEqual([])
  })

  it("clampWords não parte palavras", () => {
    expect(clampWords("um dois três quatro", 10)).toBe("um dois")
  })

  it("JSON-LD usa só dados reais e é seguro dentro de <script>", () => {
    const doc = { ...fresh(), business: { ...fresh().business, name: "A </script><b>" } }
    const ld = localBusinessJsonLd(doc, {})
    expect(ld).toMatchObject({ "@type": "LocalBusiness", telephone: "(85) 99999-0000" })
    expect(ld).not.toHaveProperty("aggregateRating")
    expect(jsonLdScriptContent(ld)).not.toContain("</script>")
  })
})

describe("velocidade", () => {
  it("só a imagem da abertura fica prioritária", () => {
    const doc = fresh()
    const s = sections(doc)
    // Marca prioridade numa imagem abaixo da dobra.
    const visit = (n: SiteNode): SiteNode =>
      n.type === "image" ? { ...n, props: { ...n.props, priority: true } } : n.children ? ({ ...n, children: n.children.map(visit) } as SiteNode) : n
    const worse = { ...doc, pages: [{ ...home(doc), root: { ...home(doc).root, children: s.map(visit) } as SiteNode }, ...doc.pages.slice(1)] }
    const before = analyzePerformance(worse)
    const { doc: fixed, changes } = optimizePerformance(worse)
    const after = analyzePerformance(fixed)
    expect(after.issues.filter((i) => i.rule === "perf.priority_below_fold")).toEqual([])
    if (before.issues.some((i) => i.rule === "perf.priority_below_fold")) expect(changes.length).toBeGreaterThan(0)
    valid(fixed)
  })

  it("vídeo da abertura vira aviso informativo e some ao desligar", () => {
    const withVideo = analyzePerformance(fresh(), { performance: { disableHeroVideo: true } })
    expect(withVideo.issues.some((i) => i.rule === "perf.hero_video")).toBe(false)
  })
})

describe("configurações, pixels e scripts", () => {
  it("valida IDs de cada provedor e gera o snippet oficial só com o ID", () => {
    for (const p of INTEGRATION_PROVIDERS) {
      expect(validIntegrationId(p, INTEGRATION_CATALOG[p].example), p).toBe(true)
      expect(validIntegrationId(p, "<script>alert(1)</script>"), p).toBe(false)
      expect(trackingSnippet(p, INTEGRATION_CATALOG[p].example).head).toContain("<script")
    }
    expect(() => trackingSnippet("ga4", "G-1');alert(1)//")).toThrow()
  })

  it("scripts: origens https declaradas, tamanho limitado", () => {
    expect(customScriptInputSchema.safeParse({ name: "Chat", placement: "head", content: "x", allowedOrigins: ["https://widget.example.com"] }).success).toBe(true)
    expect(customScriptInputSchema.safeParse({ name: "Chat", placement: "head", content: "x", allowedOrigins: ["http://a.com"] }).success).toBe(false)
    expect(customScriptInputSchema.safeParse({ name: "Chat", placement: "head", content: "x".repeat(20_001), allowedOrigins: [] }).success).toBe(false)
    expect(undeclaredOrigins('load("https://cdn.a.com/x.js"); fetch("https://api.b.io/y")', ["https://cdn.a.com"])).toEqual(["https://api.b.io"])
  })

  it("configurações inválidas viram vazio", () => {
    expect(parseSiteSettings({ seo: { ogImage: "http://inseguro.com/x.png" } })).toEqual({})
    expect(parseSiteSettings({ seo: { siteName: " Padaria " } })).toEqual({ seo: { siteName: "Padaria" } })
  })
})

describe("cabeçalho e rodapé", () => {
  const logo = {
    kind: "asset" as const,
    assetId: "11111111-1111-4111-8111-111111111111",
    path: "org/22222222-2222-4222-8222-222222222222/prototypes/33333333-3333-4333-8333-333333333333/44444444-4444-4444-8444-444444444444.webp",
    width: 600,
    height: 200,
  }
  const valid = (doc: SiteDocument) => {
    const r = parseSiteDocument(JSON.parse(JSON.stringify(doc)))
    expect(r.ok, JSON.stringify(r.ok ? null : r.issues)).toBe(true)
  }
  const headerOf = (doc: SiteDocument): PropsOf<"header"> => {
    if (doc.globals.header.type !== "header") throw new Error("sem cabeçalho")
    return doc.globals.header.props
  }
  const footerOf = (doc: SiteDocument): PropsOf<"footer"> => {
    if (doc.globals.footer.type !== "footer") throw new Error("sem rodapé")
    return doc.globals.footer.props
  }

  it("logotipo entra no cabeçalho e no rodapé, pode ficar só no cabeçalho e ser removido", () => {
    const both = setLogo(fresh(), logo)
    valid(both)
    expect(headerOf(both).logo).toEqual(logo)
    expect(footerOf(both).logo).toEqual(logo)
    expect(footerOf(setLogo(both, logo, false)).logo).toBeUndefined()
    const none = setLogo(both, null)
    expect(JSON.stringify(none.globals)).not.toContain(logo.path)
    valid(none)
  })

  it("logotipo só aceita imagem enviada para um protótipo (nada de URL externa)", () => {
    const doc = fresh()
    expect(() => updateHeader(doc, { ...headerOf(doc), logo: { ...logo, path: "https://evil.example/logo.png" } })).toThrow()
  })

  it("disposições e cor do rodapé são validadas e salvas", () => {
    let doc = fresh()
    doc = updateHeader(doc, { ...headerOf(doc), variant: "centered", logoSize: "lg", showBrand: false })
    doc = updateFooter(doc, { ...footerOf(doc), variant: "compact" })
    doc = setFooterTone(doc, "brand")
    valid(doc)
    expect(footerToneOf(doc.globals.footer.style?.base)).toBe("brand")
    expect(doc.globals.footer.style?.base.background).toBe("primary")
    expect(() => updateHeader(doc, { ...headerOf(doc), variant: "gigante" as never })).toThrow()
  })

  it("em tema escuro o rodapé usa a superfície (não fica claro)", () => {
    expect(footerToneOf(buildStarterSite(LEAD, undefined, undefined, "noturno").globals.footer.style?.base)).toBe("soft")
    expect(footerToneOf(fresh().globals.footer.style?.base)).toBe("contrast")
  })
})
