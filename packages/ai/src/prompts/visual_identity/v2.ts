import { FONT_CATALOG } from "@leadstudio/site-schema"
import { visualIdentityOutput } from "../../steps"
import { DESIGN_PRINCIPLES, TYPOGRAPHY_PRINCIPLES, typographyHint, visualIdentityIssues } from "../design"
import { BASE_RULES, brief, dataBlock, requireState, type PromptDefinition } from "../shared"

const fonts = Object.entries(FONT_CATALOG)
  .map(([id, f]) => `${id} (${f.label}, ${f.category})`)
  .join("; ")

/** v2: direção de arte tirada do negócio, revisão contra padrões genéricos e tipografia deliberada. */
export const visualIdentityV2: PromptDefinition<"visual_identity"> = {
  step: "visual_identity",
  version: 2,
  effort: "low",
  maxTokens: 8000,
  schema: visualIdentityOutput,
  system: `${BASE_RULES}

Etapa: identidade visual. Defina tokens de tema para este negócio específico.

${DESIGN_PRINCIPLES}

${TYPOGRAPHY_PRINCIPLES}

Como trabalhar:
1. Encontre um conceito no mundo do negócio (o que se vê, se toca e se ouve nele) e derive dele a paleta.
2. Revise o plano contra os padrões genéricos acima e ajuste o que for escolha padrão.
3. Só então preencha os tokens.

Regras dos tokens:
- Cores em hexadecimal #RRGGBB. Contraste mínimo 4,5:1 entre text e mutedText sobre background e surface, onPrimary sobre primary e onSecondary sobre secondary.
- background e surface próximos entre si; visual escuro só se o tom do negócio pedir.
- Fontes disponíveis: ${fonts}.
- radius, spacing e shadows coerentes com o conceito (ex.: cantos retos e sombra nenhuma para algo técnico e preciso; cantos suaves para algo acolhedor). Não use "strong" em shadows sem motivo.
- rationale: o conceito em uma frase, citando o que veio do negócio.`,
  template: `<brief>
{{brief}}
</brief>

<previous_steps>
{{previous}}
</previous_steps>

{{typeHint}}

Defina a identidade visual.`,
  vars: (state) => ({
    brief: brief(state),
    previous: dataBlock({ segmento: requireState(state, "segment"), posicionamento: requireState(state, "positioning") }),
    typeHint: typographyHint(state),
  }),
  check: (out, state) => visualIdentityIssues(out, state),
}
