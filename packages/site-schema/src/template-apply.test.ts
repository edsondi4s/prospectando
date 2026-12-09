import { describe, expect, it } from "vitest"
import { siteDocumentSchema } from "./document"
import { sectionSource } from "./sections"
import { buildStarterSite } from "./starter"
import { STARTER_TEMPLATES } from "./starter-templates"
import { applyStarterTemplate } from "./template-apply"

const lead = { name: "Padaria Sol", category: "Padaria", niche: "Padaria", phone_display: "(85) 99999-0000", city: "Fortaleza", state: "CE" }

describe("trocar o modelo de um site existente", () => {
  it("muda o visual e mantém os textos, para todos os modelos aplicáveis", () => {
    const doc = buildStarterSite(lead, undefined, undefined, "editorial")
    const texts = (d: typeof doc) => d.pages[0]?.root.children?.map((n) => JSON.stringify(sectionSource(n)?.content)) ?? []
    for (const t of STARTER_TEMPLATES) {
      if (!t.seed) {
        expect(() => applyStarterTemplate(doc, t.id)).toThrow()
        continue
      }
      const next = applyStarterTemplate(doc, t.id)
      expect(next.theme.typography.heading, t.id).toBe(t.seed.heading)
      expect(texts(next), t.id).toEqual(texts(doc))
      expect(siteDocumentSchema.safeParse(next).success, t.id).toBe(true)
    }
  })
  it("troca o modelo das seções", () => {
    const doc = buildStarterSite(lead, undefined, undefined, "editorial")
    const next = applyStarterTemplate(doc, "suico")
    const services = next.pages[0]?.root.children?.map((n) => sectionSource(n)).find((s) => s?.kind === "services")
    expect(services?.variant).toBe("carousel")
  })
})
