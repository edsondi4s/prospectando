import { describe, expect, it } from "vitest"
import { applyPrototypeFilters, enrichPrototypes, filterOptions, libraryCounts, prototypeListParamsSchema, type PrototypeRow } from "./prototype-list"

const row = (id: string, name: string, lead: PrototypeRow["lead"], created: string, status = "draft"): PrototypeRow => ({
  id,
  name,
  status,
  created_at: created,
  lead_id: lead ? `lead-${id}` : null,
  lead,
  pages: [{ count: 3 }],
})

const ROWS = [
  row("1", "Site Big Massa", { name: "Big Massa Pizzaria", niche: "Restaurante", category: "Restaurante", city: "Fortaleza", state: "CE" }, "2026-12-04T10:00:00Z"),
  row("2", "Site Padaria", { name: "Padaria São João", niche: null, category: "Padaria", city: "São Paulo", state: "SP" }, "2026-12-01T10:00:00Z", "published"),
  row("3", "Site Antigo", null, "2026-11-20T10:00:00Z"),
]
const items = enrichPrototypes(ROWS, new Set(["1"]))
const params = (raw: Record<string, string>) => prototypeListParamsSchema.parse(raw)

describe("listagem de protótipos", () => {
  it("usa o nicho do lead (ou a categoria) e marca a origem", () => {
    expect(items.map((i) => [i.niche, i.place, i.origin])).toEqual([
      ["Restaurante", "Fortaleza - CE", "ai"],
      ["Padaria", "São Paulo - SP", "template"],
      [null, null, "template"],
    ])
  })

  it("busca pelo nome do cliente sem diferenciar acento e maiúsculas", () => {
    expect(applyPrototypeFilters(items, params({ q: "sao joao" })).items.map((i) => i.id)).toEqual(["2"])
    expect(applyPrototypeFilters(items, params({ q: "PIZZARIA fortaleza" })).items.map((i) => i.id)).toEqual(["1"])
  })

  it("filtra por nicho, cidade, origem e status", () => {
    expect(applyPrototypeFilters(items, params({ niche: "Padaria" })).items.map((i) => i.id)).toEqual(["2"])
    expect(applyPrototypeFilters(items, params({ city: "Fortaleza - CE" })).items.map((i) => i.id)).toEqual(["1"])
    expect(applyPrototypeFilters(items, params({ origin: "template" })).total).toBe(2)
    expect(applyPrototypeFilters(items, params({ status: "published" })).items.map((i) => i.id)).toEqual(["2"])
  })

  it("filtra por assinatura ativa e sem assinatura", () => {
    const withSubs = items.map((i) => ({ ...i, subscription: i.id === "2" ? ("past_due" as const) : i.id === "1" ? ("active" as const) : null }))
    expect(applyPrototypeFilters(withSubs, params({ subscription: "active" })).items.map((i) => i.id)).toEqual(["1", "2"])
    expect(applyPrototypeFilters(withSubs, params({ subscription: "none" })).items.map((i) => i.id)).toEqual(["3"])
    expect(params({ subscription: "x" }).subscription).toBeUndefined()
  })

  it("ordena por mais antigos e por nome do cliente", () => {
    expect(applyPrototypeFilters(items, params({ sort: "oldest" })).items.map((i) => i.id)).toEqual(["3", "2", "1"])
    expect(applyPrototypeFilters(items, params({ sort: "name" })).items.map((i) => i.id)).toEqual(["1", "2", "3"])
  })

  it("ignora valores inválidos da URL", () => {
    expect(params({ origin: "x", sort: "y", page: "-1" })).toMatchObject({ origin: undefined, sort: "recent", page: 1 })
  })

  it("monta as opções com contagem", () => {
    expect(filterOptions(items).niches).toEqual([
      { value: "Padaria", count: 1 },
      { value: "Restaurante", count: 1 },
    ])
  })

  it("lê a visualização da URL (lista por padrão)", () => {
    expect(params({}).view).toBe("list")
    expect(params({ view: "grid" }).view).toBe("grid")
    expect(params({ view: "x" }).view).toBe("list")
  })

  it("conta protótipos e sites publicados por nicho para o menu", () => {
    const lead = (niche: string | null, category: string | null = null) => ({ niche, category })
    expect(
      libraryCounts([
        { published_version_id: null, lead: lead("Padaria") },
        { published_version_id: null, lead: lead(null, "Clínica") },
        { published_version_id: null, lead: lead("Padaria") },
        { published_version_id: null, lead: null },
        { published_version_id: "v1", lead: lead("Clínica") },
      ]),
    ).toEqual({
      drafts: { count: 4, niches: [{ value: "Clínica", count: 1 }, { value: "Padaria", count: 2 }] },
      published: { count: 1, niches: [{ value: "Clínica", count: 1 }] },
    })
  })
})
