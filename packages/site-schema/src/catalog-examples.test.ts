import { describe, expect, it } from "vitest"
import { catalogExampleFor } from "./catalog-examples"

describe("catalogExampleFor", () => {
  it("sugere exemplos do segmento do negócio", () => {
    expect(catalogExampleFor({ name: "Galetão do Paulista", category: "Restaurante" }).name).not.toMatch(/tosa/i)
    expect(catalogExampleFor({ name: "Pet Shop Garfield", category: "Pet shop" }).name).toMatch(/tosa/i)
  })
  it("usa exemplos genéricos quando não reconhece o segmento", () => {
    expect(catalogExampleFor({ name: "Empresa X", category: null }).name).toContain("produto ou serviço")
  })
})
