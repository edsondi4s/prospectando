import { sitePlanOutput } from "../../steps"
import { BASE_RULES, brief, dataBlock, leadData, requireState, type PromptDefinition } from "../shared"

export const sitePlanV1: PromptDefinition<"site_plan"> = {
  step: "site_plan",
  version: 1,
  effort: "low",
  maxTokens: 8000,
  schema: sitePlanOutput,
  system: `${BASE_RULES}

Etapa: plano do site. Decida as páginas de um site enxuto para um negócio local.
- Entre 1 e 5 páginas. A página inicial tem path "/". Paths em minúsculas, sem acentos, com hífens (ex.: "/servicos", "/sobre", "/contato").
- Prefira um site de página única quando houver pouca informação; use páginas extras só quando trouxerem conteúdo próprio.
- navigation: links do menu, apenas para paths que existem em pages.
- language: o idioma pedido em <brief>; se não houver, "pt-BR".`,
  template: `<lead_data>
{{lead}}
</lead_data>

<brief>
{{brief}}
</brief>

<previous_steps>
{{previous}}
</previous_steps>

Planeje as páginas do site.`,
  vars: (state) => ({
    lead: leadData(state),
    brief: brief(state),
    previous: dataBlock({
      analise: requireState(state, "analyze_lead"),
      segmento: requireState(state, "segment"),
      posicionamento: requireState(state, "positioning"),
    }),
  }),
  check: (out, state) => {
    const issues: string[] = []
    const paths = out.pages.map((p) => p.path)
    if (!paths.includes("/")) issues.push('Inclua a página inicial com path "/".')
    if (new Set(paths).size !== paths.length) issues.push("Há paths de página repetidos.")
    for (const nav of out.navigation) {
      if (!paths.includes(nav.path)) issues.push(`O link de menu "${nav.label}" aponta para ${nav.path}, que não está em pages.`)
    }
    if (state.input.language && out.language !== state.input.language) {
      issues.push(`O idioma deve ser ${state.input.language}.`)
    }
    return issues
  },
}
