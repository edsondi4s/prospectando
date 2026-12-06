import { describe, expect, it } from "vitest"
import { isValidSiteSlug, suggestSiteSlug } from "./site-slug"

describe("endereço do site", () => {
  it("sugere a partir do nome", () => {
    expect(suggestSiteSlug("Churrascaria e Pizzaria Brasa & Forno")).toBe("churrascaria-e-pizzaria-brasa-e-forno")
    expect(suggestSiteSlug("Padaria São João")).toBe("padaria-sao-joao")
    expect(suggestSiteSlug("A1")).toBe("site-a1")
    expect(suggestSiteSlug("Admin")).toBe("admin-site")
    expect(isValidSiteSlug(suggestSiteSlug("Clínica Odontológica Sorriso Perfeito de Fortaleza Centro"))).toBe(true)
  })
  it("valida como o banco", () => {
    expect(isValidSiteSlug("padaria-centro")).toBe(true)
    expect(isValidSiteSlug("-x")).toBe(false)
    expect(isValidSiteSlug("www")).toBe(false)
    expect(isValidSiteSlug("Padaria")).toBe(false)
  })
})
