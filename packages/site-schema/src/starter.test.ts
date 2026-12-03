import { describe, expect, it } from "vitest"
import { parseSiteDocument } from "./document"
import { walk, type SiteNode } from "./node"
import { auditSiteDocument } from "./seo"
import { buildStarterSite, STARTER_PRESETS, starterPresetFor, type StarterLead } from "./starter"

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
