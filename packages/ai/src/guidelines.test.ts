import { describe, expect, it } from "vitest"
import { guidelinesForSegment, parseSkillFile, titleFromSkillName, type JobGuideline } from "./guidelines"

describe("parseSkillFile", () => {
  it("lê name e description do frontmatter e devolve o corpo sem ele", () => {
    const raw = "﻿---\r\nname: frontend-design\r\ndescription: \"Interfaces com direção estética clara\"\r\nlicense: MIT\r\n---\r\n\r\n# Design\r\nUse contraste.\r\n"
    expect(parseSkillFile(raw)).toEqual({
      name: "frontend-design",
      description: "Interfaces com direção estética clara",
      body: "# Design\nUse contraste.",
    })
  })

  it("entende descrição em bloco dobrado", () => {
    const raw = "---\nname: copy\ndescription: >\n  Escreva para o visitante,\n  não para o dono.\nallowed-tools: Read\n---\nCorpo"
    const parsed = parseSkillFile(raw)
    expect(parsed.description).toBe("Escreva para o visitante, não para o dono.")
    expect(parsed.body).toBe("Corpo")
  })

  it("sem frontmatter, o arquivo inteiro é o corpo", () => {
    expect(parseSkillFile("# Só texto\n---\nlinha")).toEqual({ name: null, description: null, body: "# Só texto\n---\nlinha" })
  })

  it("gera título legível a partir do nome da skill", () => {
    expect(titleFromSkillName("frontend-design_v2")).toBe("Frontend design v2")
  })
})

describe("guidelinesForSegment", () => {
  const list: JobGuideline[] = [
    { id: "a", title: "Todas", segments: [], content: "x" },
    { id: "b", title: "Comida", segments: ["food"], content: "y" },
  ]
  it("lista vazia vale para todos; as demais só para o segmento", () => {
    expect(guidelinesForSegment(list, "food").map((g) => g.id)).toEqual(["a", "b"])
    expect(guidelinesForSegment(list, "beauty").map((g) => g.id)).toEqual(["a"])
    expect(guidelinesForSegment(list, undefined).map((g) => g.id)).toEqual(["a"])
  })
})

describe("SEGMENT_LABELS", () => {
  it("cobre exatamente os segmentos do pipeline", async () => {
    const { SEGMENTS } = await import("./steps")
    const { GUIDELINE_SEGMENTS } = await import("./guidelines")
    expect([...GUIDELINE_SEGMENTS].sort()).toEqual([...SEGMENTS].sort())
  })
})
