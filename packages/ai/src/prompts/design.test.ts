import { describe, expect, it } from "vitest"
import type { PipelineState, StepOutput } from "../steps"
import { copyIssues, typographyHint, visualIdentityIssues } from "./design"

const state = (over: Partial<PipelineState> = {}) =>
  ({ lead: { category: "Padaria", niche: "padaria" }, input: {}, ...over }) as unknown as PipelineState

const identity = (colors: Record<string, string>, heading = "lora", body = "nunito") =>
  ({
    colors: { background: "#ffffff", primary: "#1d4ed8", accent: "#0f766e", ...colors },
    typography: { heading, body },
  }) as unknown as StepOutput<"visual_identity">

describe("visualIdentityIssues", () => {
  it("aceita uma paleta e um par de fontes deliberados", () => {
    expect(visualIdentityIssues(identity({}), state())).toEqual([])
  })

  it("aponta duas fontes diferentes da mesma categoria", () => {
    const issues = visualIdentityIssues(identity({}, "inter", "dm-sans"), state())
    expect(issues.join(" ")).toMatch(/mesma categoria/)
  })

  it("aponta creme com terracota, a menos que o usuário peça", () => {
    const out = identity({ background: "#f5f1e9", primary: "#d97757" })
    expect(visualIdentityIssues(out, state()).join(" ")).toMatch(/creme/)
    expect(visualIdentityIssues(out, state({ input: { instructions: "Quero creme e terracota" } } as never))).toEqual([])
  })

  it("aponta fundo quase preto com destaque neon", () => {
    const out = identity({ background: "#0a0a0a", primary: "#39ff14" })
    expect(visualIdentityIssues(out, state()).join(" ")).toMatch(/neon/)
  })
})

describe("typographyHint", () => {
  it("sugere um ponto de partida pelo segmento", () => {
    expect(typographyHint(state())).toMatch(/Lora/)
    expect(typographyHint(state({ lead: { category: "Loja de tintas", niche: null } } as never))).toMatch(/Sem ponto de partida/)
  })
})

describe("copyIssues", () => {
  it("aponta botões vagos, caixa alta e enfeites", () => {
    const out = {
      headerCta: { label: "Saiba mais" },
      pages: [
        {
          sections: [
            { kind: "hero", content: { headline: "PÃO QUENTE TODO DIA", eyebrow: "", primaryCta: { label: "Pedir agora →" } } },
            { kind: "services", content: { heading: "Serviços", items: [{ title: "Pães · Bolos · Doces" }] } },
          ],
        },
      ],
    } as unknown as StepOutput<"copywriting">
    const issues = copyIssues(out).join("\n")
    expect(issues).toMatch(/headerCta.label/)
    expect(issues).toMatch(/caixa alta/)
    expect(issues).toMatch(/seta/)
    expect(issues).toMatch(/ponto médio/)
  })

  it("aceita textos específicos", () => {
    const out = {
      headerCta: { label: "Encomendar bolo" },
      pages: [{ sections: [{ kind: "hero", content: { headline: "Pão de fermentação natural no Panamericano", primaryCta: { label: "Ver cardápio" } } }] }],
    } as unknown as StepOutput<"copywriting">
    expect(copyIssues(out)).toEqual([])
  })
})
