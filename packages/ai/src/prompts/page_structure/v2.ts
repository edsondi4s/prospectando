import { GENERATED_SECTION_KINDS } from "@leadstudio/site-schema"
import { pageStructureOutput } from "../../steps"
import { BASE_RULES, brief, dataBlock, requireState, type PromptDefinition } from "../shared"

/** v2: hero com o que é mais característico do negócio, home enxuta, sem seções redundantes. */
export const pageStructureV2: PromptDefinition<"page_structure"> = {
  step: "page_structure",
  version: 2,
  effort: "low",
  maxTokens: 8000,
  schema: pageStructureOutput,
  system: `${BASE_RULES}

Etapa: estrutura das páginas. Para cada página do plano, escolha a sequência de seções do catálogo: ${GENERATED_SECTION_KINDS.join(", ")}.
- Use exatamente os paths do plano, uma entrada por página.
- A página "/" começa com "hero". "hero" só pode ser a primeira seção de uma página.
- Não repita o mesmo tipo de seção na mesma página.
- O site precisa ter ao menos uma seção "contact".
- "gallery" mostra imagens ilustrativas; use só se o negócio for visual (comida, beleza, ambientes, obras).
- Cada seção tem uma função própria. Não use "services" e "benefits" na mesma página se forem dizer a mesma coisa em cartões parecidos; prefira uma seção forte.
- A página "/" tem de 3 a 7 seções: o que o negócio faz, por que confiar e como entrar em contato, nessa ordem de importância.
- Pense no hero como a abertura com o que é mais característico deste negócio; as seções seguintes sustentam essa abertura.`,
  template: `<brief>
{{brief}}
</brief>

<previous_steps>
{{previous}}
</previous_steps>

Defina as seções de cada página.`,
  vars: (state) => ({
    brief: brief(state),
    previous: dataBlock({
      posicionamento: requireState(state, "positioning"),
      plano: requireState(state, "site_plan"),
    }),
  }),
  check: (out, state) => {
    const issues: string[] = []
    const planned = requireState(state, "site_plan").pages.map((p) => p.path)
    const got = out.pages.map((p) => p.path)
    for (const path of planned) if (!got.includes(path)) issues.push(`Falta a página ${path}.`)
    for (const path of got) if (!planned.includes(path)) issues.push(`A página ${path} não está no plano.`)
    if (new Set(got).size !== got.length) issues.push("Há páginas repetidas.")
    let contact = false
    for (const page of out.pages) {
      if (page.path === "/" && page.sections[0] !== "hero") issues.push('A página "/" deve começar com "hero".')
      page.sections.forEach((kind, i) => {
        if (kind === "hero" && i > 0) issues.push(`Em ${page.path}, "hero" só pode ser a primeira seção.`)
      })
      if (new Set(page.sections).size !== page.sections.length) issues.push(`Em ${page.path} há seções repetidas.`)
      if (page.sections.includes("contact")) contact = true
    }
    if (!contact) issues.push('Inclua uma seção "contact" em alguma página.')
    const home = out.pages.find((p) => p.path === "/")
    if (home && (home.sections.length < 3 || home.sections.length > 7)) {
      issues.push(`A página "/" tem ${home.sections.length} seções; use de 3 a 7.`)
    }
    return issues
  },
}
