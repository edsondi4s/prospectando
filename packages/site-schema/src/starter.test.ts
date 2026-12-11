import { describe, expect, it } from "vitest"
import { parseSiteDocument } from "./document"
import { walk, type SiteNode } from "./node"
import { auditSiteDocument } from "./seo"
import { contrastRatio, paletteContrastIssues } from "./color"
import type { MediaLibrary, StockImage } from "./media"
import { buildStarterSite, STARTER_PRESETS, starterMediaRequest, starterPresetFor, type StarterLead } from "./starter"
import { STARTER_TEMPLATES } from "./starter-templates"

const FULL: StarterLead = {
  name: "Padaria Sol Nascente",
  category: "Padaria",
  niche: "Padaria",
  phone_display: "(85) 99999-0000",
  email: "contato@padariasol.com.br",
  address: "Rua das Flores, 100 - Panamericano",
  city: "Fortaleza",
  state: "CE",
  rating: 4.6,
  ratings_count: 120,
}

function home(doc: { pages: { root: SiteNode }[] }): SiteNode {
  const page = doc.pages[0]
  if (!page) throw new Error("sem página")
  return page.root
}

function texts(root: SiteNode): string[] {
  const out: string[] = []
  walk(root, (n) => {
    if (n.type === "heading") out.push(n.props.text)
    if (n.type === "button") out.push(`${n.props.label} -> ${n.props.href}`)
  })
  return out
}

describe("buildStarterSite", () => {
  it("gera documento válido e sem erros de auditoria para todos os segmentos", () => {
    const leads: StarterLead[] = [
      ...STARTER_PRESETS.map((p) => ({ ...FULL, name: `Negócio ${p.id}`, category: p.label, niche: null })),
      { name: "Empresa Sem Categoria" },
      { name: "Um nome de negócio bem comprido para testar os limites de tamanho dos títulos", category: "Oficina", city: "São José dos Campos" },
    ]
    for (const lead of leads) {
      const doc = buildStarterSite(lead)
      const parsed = parseSiteDocument(JSON.parse(JSON.stringify(doc)))
      expect(parsed.ok, `${lead.name}: ${JSON.stringify(parsed.ok ? null : parsed.issues)}`).toBe(true)
      const audit = auditSiteDocument(doc)
      expect(audit.issues, lead.name).toEqual([])
    }
  })

  it("usa os dados reais do lead (contato, avaliação, cidade)", () => {
    const doc = buildStarterSite(FULL)
    const json = JSON.stringify(doc)
    expect(json).toContain('"text":"(85) 99999-0000","href":"tel:+5585999990000"')
    expect(json).toContain("https://wa.me/5585999990000")
    expect(json).toContain("★ 4,6")
    expect(json).toContain("120 avaliações no Google")
    expect(doc.pages[0]?.seo.title).toBe("Padaria Sol Nascente | Padaria em Fortaleza")
    expect(texts(home(doc))[0]).toMatch(/Fortaleza/)
  })

  it("sem telefone, nenhum link de WhatsApp é criado e os botões levam ao contato", () => {
    const doc = buildStarterSite({ name: "Oficina do Zé", category: "Oficina mecânica" })
    const json = JSON.stringify(doc)
    expect(json).not.toContain("wa.me")
    expect(json).not.toMatch(/whatsapp/i)
    expect(json).not.toContain("avaliações")
    for (const t of texts(home(doc)).filter((x) => x.includes("->"))) expect(t).toMatch(/#contato$/)
  })

  it("sem telefone, nenhum segmento menciona WhatsApp", () => {
    for (const p of STARTER_PRESETS) {
      const doc = buildStarterSite({ name: `Negócio ${p.id}`, category: p.label })
      expect(JSON.stringify(doc), p.id).not.toMatch(/whatsapp/i)
    }
  })

  it("escolhe o modelo pelo nicho ou categoria e varia pelo nome", () => {
    expect(starterPresetFor({ name: "X", niche: "Pet shop" }).id).toBe("pet")
    expect(starterPresetFor({ name: "X", category: "Clínica odontológica" }).id).toBe("saude")
    expect(starterPresetFor({ name: "Barbearia do Léo" }).id).toBe("beleza")
    expect(starterPresetFor({ name: "Empresa X" }).id).toBe("geral")
    const fonts = new Set(["Padaria A", "Padaria B", "Padaria C", "Padaria D"].map((name) => buildStarterSite({ ...FULL, name }).theme.typography.heading))
    expect(fonts.size).toBe(2)
  })

  it("é determinístico para o mesmo lead (exceto ids)", () => {
    let i = 0
    const ids = () => `n${String(i++).padStart(6, "0")}`
    const a = buildStarterSite(FULL, ids)
    i = 0
    expect(buildStarterSite(FULL, ids)).toEqual(a)
  })
})

const photo = (id: number): StockImage => ({
  kind: "stock",
  provider: "pexels",
  url: `https://images.pexels.com/photos/${String(id)}/pexels-photo-${String(id)}.jpeg`,
  width: 4000,
  height: 2667,
  credit: { name: "Ana Souza", url: "https://www.pexels.com/@ana-souza" },
})

/** Biblioteca com foto para todas as descrições pedidas (e vídeo, se pedido). */
function fullMedia(lead: StarterLead, templateId: (typeof STARTER_TEMPLATES)[number]["id"]): MediaLibrary {
  const request = starterMediaRequest(lead, templateId)
  return {
    images: Object.fromEntries(request.descriptions.map((d, i) => [d, photo(i + 1)])),
    ctaImage: photo(99),
    ...(request.videoQuery
      ? {
          heroVideo: {
            provider: "pexels" as const,
            url: "https://videos.pexels.com/video-files/856171/856171-hd_1920_1080_30fps.mp4",
            width: 1920,
            height: 1080,
            poster: photo(98),
            credit: { name: "João Lima", url: "https://www.pexels.com/@joao-lima" },
          },
        }
      : {}),
  }
}

function sectionKinds(doc: { pages: { root: SiteNode }[] }): string[] {
  const out: string[] = []
  walk(home(doc), (n) => {
    const src = (n.props as { source?: { kind?: string; variant?: string } }).source
    if (n.type === "section" && src?.kind) out.push(`${src.kind}:${src.variant ?? ""}`)
  })
  return out
}

describe("modelos premium do site pronto", () => {
  const leads: StarterLead[] = [FULL, { name: "Oficina do Zé", category: "Oficina mecânica" }, { name: "Empresa Sem Categoria" }]

  it("todo modelo gera documento válido, sem erros de auditoria e com contraste AA, com e sem mídia", () => {
    for (const t of STARTER_TEMPLATES) {
      for (const lead of leads) {
        for (const media of [undefined, fullMedia(lead, t.id)]) {
          const doc = buildStarterSite(lead, undefined, media, t.id)
          const label = `${t.id} / ${lead.name} / ${media ? "com mídia" : "sem mídia"}`
          const parsed = parseSiteDocument(JSON.parse(JSON.stringify(doc)))
          expect(parsed.ok, `${label}: ${JSON.stringify(parsed.ok ? null : parsed.issues)}`).toBe(true)
          expect(auditSiteDocument(doc).issues, label).toEqual([])
          expect(paletteContrastIssues(doc.theme.colors), label).toEqual([])
        }
      }
    }
  })

  it("a cor principal tem contraste AA (4,5:1) com o fundo e a superfície: rótulos pequenos usam essa cor", () => {
    for (const t of STARTER_TEMPLATES) {
      if (!t.seed) continue
      const c = buildStarterSite(FULL, undefined, undefined, t.id).theme.colors
      expect(contrastRatio(c.primary, c.background), `${t.id} fundo`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(c.primary, c.surface), `${t.id} superfície`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("modelos premium trazem como funciona, galeria (com fotos) e perguntas frequentes", () => {
    const doc = buildStarterSite(FULL, undefined, fullMedia(FULL, "editorial"), "editorial")
    expect(sectionKinds(doc)).toEqual([
      "hero:split",
      "about:image-right",
      "services:numbered",
      "benefits:steps",
      "gallery:featured",
      "faq:accordion-split",
      "cta:card",
      "contact:split",
    ])
    expect(doc.theme.typography).toEqual({ heading: "source-serif-4", body: "dm-sans", scale: "large" })
    const json = JSON.stringify(doc)
    expect(json).toContain("Rua das Flores, 100 - Panamericano, Fortaleza - CE")
    expect(json).toContain("(85) 99999-0000")
  })

  it("sem fotos, troca modelos que dependem de imagem e omite a galeria", () => {
    const kinds = sectionKinds(buildStarterSite(FULL, undefined, undefined, "noturno"))
    expect(kinds).toContain("hero:minimal")
    expect(kinds).toContain("about:editorial")
    expect(kinds).toContain("cta:centered")
    expect(kinds.some((k) => k.startsWith("gallery"))).toBe(false)
  })

  it("usa o vídeo de fundo quando o modelo pede e o banco encontrou", () => {
    expect(starterMediaRequest(FULL, "noturno").videoQuery).toBeTruthy()
    expect(starterMediaRequest(FULL, "editorial").videoQuery).toBeUndefined()
    expect(sectionKinds(buildStarterSite(FULL, undefined, fullMedia(FULL, "noturno"), "noturno"))[0]).toBe("hero:video")
  })

  it("sem telefone, os modelos premium não citam WhatsApp", () => {
    for (const t of STARTER_TEMPLATES) {
      const doc = buildStarterSite({ name: "Oficina do Zé", category: "Oficina mecânica" }, undefined, undefined, t.id)
      expect(JSON.stringify(doc), t.id).not.toMatch(/whatsapp|wa\.me/i)
    }
  })

  it("o modelo essencial continua igual ao padrão", () => {
    let i = 0
    const ids = () => `n${String(i++).padStart(6, "0")}`
    const a = buildStarterSite(FULL, ids)
    i = 0
    expect(buildStarterSite(FULL, ids, undefined, "essencial")).toEqual(a)
  })
})

describe("modelos com estilo próprio", () => {
  const lead: StarterLead = { name: "Studio Forma", category: "Estúdio", niche: "Academia", phone_display: "(85) 98888-0000", city: "Fortaleza", state: "CE" }
  it("cada modelo novo tem menu, estilo visual e estrutura diferentes, com um H1 só", () => {
    const signatures = new Set<string>()
    for (const t of STARTER_TEMPLATES.filter((x) => "look" in x)) {
      const doc = buildStarterSite(lead, undefined, undefined, t.id)
      expect(parseSiteDocument(doc).ok, t.id).toBe(true)
      expect(doc.theme.look, t.id).toEqual(t.look)
      const header = doc.globals.header
      expect(header.type === "header" ? (header.props.variant ?? "classic") : null, t.id).toBe(t.header)
      const kinds = (doc.pages[0]?.root.children ?? []).map((s) => (s.type === "section" ? s.props.source?.kind : null))
      if ("ticker" in t) expect(kinds[1], t.id).toBe("ticker")
      let h1 = 0
      walk(home(doc), (n) => { if (n.type === "heading" && n.props.level === 1) h1++ })
      expect(h1, t.id).toBe(1)
      signatures.add(JSON.stringify([t.header, t.look, kinds]))
    }
    expect(signatures.size).toBe(STARTER_TEMPLATES.filter((x) => "look" in x).length)
  })
})

describe("modelos recomendados por segmento", () => {
  it("indica vários modelos válidos e distintos para cada segmento", async () => {
    const { recommendedTemplates } = await import("./starter")
    const { isStarterTemplateId } = await import("./starter-templates")
    for (const niche of ["padaria", "barbearia", "clínica odontológica", "pet shop", "academia", "oficina", "advogado", "escola", "pousada", "loja de roupas", "xyz"]) {
      const r = recommendedTemplates({ niche, category: null, name: "Teste" })
      expect(r.ids.length, niche).toBeGreaterThanOrEqual(3)
      expect(new Set(r.ids).size).toBe(r.ids.length)
      for (const id of r.ids) expect(isStarterTemplateId(id), id).toBe(true)
    }
  })
})

describe("abertura em carrossel (modelo Panorama)", () => {
  it("leva as fotos extras para o fundo da abertura, sem repetir", () => {
    const doc = buildStarterSite(FULL, undefined, fullMedia(FULL, "panorama"), "panorama")
    let slides: unknown[] | undefined
    let main: unknown
    walk((doc.pages[0] ?? { root: { id: "x", type: "page", props: {} } as SiteNode }).root, (n) => {
      const bd = (n.props as { backdrop?: { image?: { url?: string }; slides?: { url?: string }[] } }).backdrop
      if (bd?.slides) {
        slides = bd.slides
        main = bd.image
      }
    })
    expect(slides?.length).toBeGreaterThanOrEqual(1)
    const urls = [main, ...(slides ?? [])].map((p) => (p as { url: string }).url)
    expect(new Set(urls).size).toBe(urls.length)
  })
})

describe("buildStarterSite com textos do próprio negócio", () => {
  it("usa slogan, apresentação e serviços informados", () => {
    const doc = buildStarterSite({
      name: "Pizzaria Bella",
      niche: "Pizzaria",
      phone_display: "(85) 99999-0000",
      city: "Fortaleza",
      slogan: "A melhor massa fina da cidade",
      about: "Desde 2010 servimos pizzas artesanais no forno a lenha.",
      services: ["Pizza margherita", "Pizza calabresa", "Entrega rápida"],
    })
    const json = JSON.stringify(doc)
    expect(json).toContain("A melhor massa fina da cidade")
    expect(json).toContain("Desde 2010 servimos pizzas artesanais")
    expect(json).toContain("Pizza calabresa")
    expect(parseSiteDocument(JSON.parse(json)).ok).toBe(true)
  })

  it("ignora lista de serviços com menos de dois itens", () => {
    const doc = buildStarterSite({ name: "Pizzaria Bella", niche: "Pizzaria", services: ["Só um"] })
    expect(JSON.stringify(doc)).not.toContain("Só um")
  })
})
