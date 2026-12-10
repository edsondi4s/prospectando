import { describe, expect, it } from "vitest"
import { catalogItemSlugs, catalogOrderHref, catalogSlug, catalogSlugFromPath } from "./catalog"
import { hrefSchema, walk, type SiteNode } from "./node"
import { insertSection } from "./editor"
import type { Photo } from "./media"
import {
  applyCatalogItems,
  catalogItemPaths,
  composeCatalogItemPage,
  composeContextFor,
  findCatalogItem,
  sectionSource,
  type CatalogItem,
  type SectionContent,
} from "./sections"
import { buildStarterSite } from "./starter"

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error("valor ausente")
  return v
}

const ITEMS: CatalogItem[] = [
    { name: "Banho e Tosa (porte médio)", category: "Banho", summary: "Banho completo e tosa higiênica.", description: "Inclui hidratação.\n\nDuração de 1h30.", price: "R$ 80,00", imageDescription: "Cão após o banho" },
    { name: "Consulta D'Ávila", category: "", summary: "Avaliação inicial.", description: "", price: "", imageDescription: "Consultório" },
    { name: "Banho e tosa (porte médio)", category: "", summary: "Repetido.", description: "", price: "R$ 90", imageDescription: "Outro cão" },
]
const CONTENT: SectionContent<"catalog"> = { heading: "Serviços e preços", intro: "", orderLabel: "", items: ITEMS }

function withCatalog() {
  const base = buildStarterSite({ name: "Pet Shop Garfield", category: "Pet shop", phone_display: "(85) 99999-0000", city: "Fortaleza" })
  const page = must(base.pages[0])
  return insertSection(base, page.id, 1, "catalog", { content: CONTENT }).doc
}

const texts = (root: SiteNode): string[] => {
  const out: string[] = []
  walk(root, (n) => {
    if (n.type === "heading") out.push(n.props.text)
    if (n.type === "text") out.push(n.props.content.map((c) => c.text).join(""))
    if (n.type === "button") out.push(`[${n.props.label}](${n.props.href})`)
  })
  return out
}

describe("catálogo", () => {
  it("gera trechos de URL sem acentos e únicos", () => {
    expect(catalogSlug("Banho e Tosa (porte médio)")).toBe("banho-e-tosa-porte-medio")
    expect(catalogSlug("!!!")).toBe("item")
    expect(catalogItemSlugs(ITEMS)).toEqual(["banho-e-tosa-porte-medio", "consulta-d-avila", "banho-e-tosa-porte-medio-2"])
    expect(catalogSlugFromPath("/catalogo/consulta-d-avila")).toBe("consulta-d-avila")
    expect(catalogSlugFromPath("/catalogo/../x")).toBeNull()
  })

  it("monta o link do WhatsApp com a mensagem e passa na validação de links", () => {
    const href = catalogOrderHref("5585999990000", must(ITEMS[1]))
    expect(href.startsWith("https://wa.me/5585999990000?text=")).toBe(true)
    expect(href).not.toContain("'")
    expect(decodeURIComponent(must(href.split("text=")[1]))).toBe("Olá! Vi no site: *Consulta D'Ávila*. Gostaria de mais informações.")
    expect(hrefSchema.safeParse(href).success).toBe(true)
  })

  it("mostra preço ou 'Sob consulta' e botões de pedido e detalhes", () => {
    const doc = withCatalog()
    const all = texts(must(doc.pages[0]).root).join("\n")
    expect(all).toContain("R$ 80,00")
    expect(all).toContain("Sob consulta")
    expect(JSON.stringify(doc)).toContain('"href":"/catalogo/banho-e-tosa-porte-medio-2"')
    expect(all).toMatch(/\[Pedir pelo WhatsApp\]\(https:\/\/wa\.me\/5585999990000\?text=/)
  })

  it("monta a página do item com H1, descrição em parágrafos e outros itens", () => {
    const doc = withCatalog()
    expect(catalogItemPaths(doc.pages)).toHaveLength(3)
    const match = findCatalogItem(doc.pages, "/catalogo/banho-e-tosa-porte-medio")
    expect(match?.item.price).toBe("R$ 80,00")
    const root = composeCatalogItemPage(composeContextFor(doc), must(match))
    let h1 = 0
    walk(root, (n) => {
      if (n.type === "heading" && n.props.level === 1) h1++
    })
    expect(h1).toBe(1)
    const all = texts(root)
    expect(all).toContain("Inclui hidratação.")
    expect(all).toContain("Duração de 1h30.")
    expect(all).toContain("Veja também")
    expect(all).toContain("Consulta D'Ávila")
    expect(findCatalogItem(doc.pages, "/catalogo/nao-existe")).toBeNull()
  })

  it("sem telefone, o botão leva ao contato", () => {
    const base = buildStarterSite({ name: "Loja Sem Fone", category: "Loja" })
    const doc = insertSection(base, must(base.pages[0]).id, 1, "catalog", { content: CONTENT }).doc
    expect(texts(must(doc.pages[0]).root).join("\n")).not.toContain("wa.me")
  })

  it("coloca os itens do cadastro na seção e retira a seção sem itens", () => {
    const base = buildStarterSite({ name: "Pet Shop Garfield", category: "Pet shop", phone_display: "(85) 99999-0000" })
    const doc = insertSection(base, must(base.pages[0]).id, 1, "catalog", { content: { heading: "Catálogo", intro: "", orderLabel: "" } }).doc
    const ctx = composeContextFor(doc)
    const kinds = (pages: { root: SiteNode }[]) => (must(pages[0]).root.children ?? []).map((n) => sectionSource(n)?.kind)
    expect(kinds(applyCatalogItems(doc.pages, [], ctx))).not.toContain("catalog")
    const photo: Photo = { kind: "asset", assetId: "6f1f7a8e-3b7a-4c55-9a51-0d1e2f3a4b5c", path: "org/6f1f7a8e-3b7a-4c55-9a51-0d1e2f3a4b5c/prototypes/6f1f7a8e-3b7a-4c55-9a51-0d1e2f3a4b5c/6f1f7a8e-3b7a-4c55-9a51-0d1e2f3a4b5c.webp", width: 800, height: 600 }
    const pages = applyCatalogItems(doc.pages, [
      { name: "Banho", category: "", summary: "Banho completo.", description: "", price: "R$ 50", image: photo },
      { name: "Banho", category: "", summary: "Outro.", description: "", price: "", image: null },
    ], ctx)
    expect(kinds(pages)).toContain("catalog")
    const json = JSON.stringify(pages)
    expect(json).toContain("R$ 50")
    expect(json).toContain(photo.path)
    expect(catalogItemPaths(pages)).toEqual(["/catalogo/banho", "/catalogo/banho-2"])
  })
})
