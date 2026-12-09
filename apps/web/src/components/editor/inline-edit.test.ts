import { describe, expect, it } from "vitest"
import { setAt, textLeaves } from "./inline-edit"

const content = {
  headline: "Pão quentinho",
  primaryCta: { label: "Pedir agora", target: "whatsapp" },
  items: [{ title: "Bolos", description: "Para festas", icon: "heart" }],
  imageDescription: "Balcão",
}

describe("edição direta", () => {
  it("lista só os textos visíveis, com o caminho", () => {
    expect(textLeaves(content)).toEqual([
      { path: ["headline"], value: "Pão quentinho" },
      { path: ["primaryCta", "label"], value: "Pedir agora" },
      { path: ["items", 0, "title"], value: "Bolos" },
      { path: ["items", 0, "description"], value: "Para festas" },
    ])
  })
  it("troca o valor no caminho sem alterar o original", () => {
    const next = setAt(content, ["items", 0, "title"], "Tortas")
    expect(next.items[0]?.title).toBe("Tortas")
    expect(content.items[0]?.title).toBe("Bolos")
    expect(next.headline).toBe(content.headline)
  })
})
