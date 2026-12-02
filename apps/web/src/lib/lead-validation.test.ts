import { describe, expect, it } from "vitest"
import { importSchema, leadFormSchema, leadListParamsSchema, normalizeSearch, phoneToE164, prospectingSearchSchema } from "./lead-validation"

describe("phoneToE164", () => {
  it("aceita formatos brasileiros e internacionais", () => {
    expect(phoneToE164("(11) 99999-0001")).toBe("+5511999990001")
    expect(phoneToE164("11 3333-4444")).toBe("+551133334444")
    expect(phoneToE164("55 11 99999-0001")).toBe("+5511999990001")
    expect(phoneToE164("+1 415 555 0100")).toBe("+14155550100")
    expect(phoneToE164("123")).toBeNull()
    expect(phoneToE164("")).toBeNull()
  })
})

describe("leadFormSchema", () => {
  it("normaliza website, telefone e campos vazios", () => {
    const parsed = leadFormSchema.parse({ name: " Padaria ", websiteUrl: "padaria.com.br", phone: "(11) 99999-0001", niche: "" })
    expect(parsed).toMatchObject({
      name: "Padaria",
      websiteUrl: "https://padaria.com.br/",
      phone: { e164: "+5511999990001", display: "(11) 99999-0001" },
      niche: null,
      email: null,
      doNotContact: false,
    })
  })

  it("rejeita esquemas perigosos, telefone e e-mail inválidos e campos extras", () => {
    expect(leadFormSchema.safeParse({ name: "X", websiteUrl: "javascript:alert(1)" }).success).toBe(false)
    expect(leadFormSchema.safeParse({ name: "X", phone: "12" }).success).toBe(false)
    expect(leadFormSchema.safeParse({ name: "X", email: "nope" }).success).toBe(false)
    expect(leadFormSchema.safeParse({ name: "X", organization_id: "y" }).success).toBe(false)
    expect(leadFormSchema.safeParse({ name: "" }).success).toBe(false)
  })
})

describe("leadListParamsSchema", () => {
  it("ignora parâmetros inválidos em vez de falhar", () => {
    expect(leadListParamsSchema.parse({ page: "-3", sort: "drop table", stage: "x", minScore: "500" })).toEqual({
      page: 1,
      sort: "recent",
      q: undefined,
      stage: undefined,
      owner: undefined,
      website: undefined,
      minScore: undefined,
    })
  })
})

describe("prospecção", () => {
  it("valida a busca e limita o raio", () => {
    expect(prospectingSearchSchema.safeParse({ keyword: "p" }).success).toBe(false)
    expect(prospectingSearchSchema.safeParse({ keyword: "padaria", radiusKm: 80 }).success).toBe(false)
    expect(prospectingSearchSchema.parse({ keyword: "padaria", region: "Moema" })).toMatchObject({ center: null, radiusKm: 5 })
    expect(prospectingSearchSchema.parse({ keyword: "padaria", region: "Moema" }).limit).toBe(20)
    expect(prospectingSearchSchema.safeParse({ keyword: "padaria", region: "Moema", limit: 500 }).success).toBe(false)
  })

  it("limita a importação a 60 itens", () => {
    const item = {
      placeId: "node/1",
      name: "N",
      address: null,
      city: null,
      state: null,
      latitude: null,
      longitude: null,
      websiteUrl: null,
      phoneE164: null,
      phoneDisplay: null,
      email: null,
      category: null,
      primaryType: null,
      openingHours: null,
    }
    const base = { orgId: "6f1c2b9e-1d2a-4c3b-8a7e-0b1c2d3e4f50", searchId: null, niche: null }
    expect(importSchema.safeParse({ ...base, items: [item] }).success).toBe(true)
    expect(importSchema.safeParse({ ...base, items: Array.from({ length: 61 }, () => item) }).success).toBe(false)
    expect(importSchema.safeParse({ ...base, items: [{ ...item, placeId: "ChIJ123" }] }).success).toBe(false)
  })
})

describe("normalizeSearch", () => {
  it("espelha app.normalize_text", () => {
    expect(normalizeSearch("  Padaria São João!! ")).toBe("padaria sao joao")
    expect(normalizeSearch("%_'")).toBe("")
  })
})
