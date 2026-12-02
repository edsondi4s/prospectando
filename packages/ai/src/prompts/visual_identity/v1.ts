import { FONT_CATALOG } from "@leadstudio/site-schema"
import { visualIdentityOutput } from "../../steps"
import { BASE_RULES, brief, dataBlock, requireState, type PromptDefinition } from "../shared"

const fonts = Object.entries(FONT_CATALOG)
  .map(([id, f]) => `${id} (${f.label}, ${f.category})`)
  .join("; ")

export const visualIdentityV1: PromptDefinition<"visual_identity"> = {
  step: "visual_identity",
  version: 1,
  effort: "low",
  maxTokens: 8000,
  schema: visualIdentityOutput,
  system: `${BASE_RULES}

Etapa: identidade visual. Defina tokens de tema coerentes com o segmento e o tom.
- Cores em hexadecimal #RRGGBB. Garanta contraste de leitura: text e mutedText sobre background e surface; onPrimary sobre primary; onSecondary sobre secondary (mínimo 4,5:1).
- background e surface claros e próximos entre si, salvo se o tom pedir um visual escuro.
- Fontes disponíveis: ${fonts}. No máximo duas famílias (heading e body podem ser iguais).
- rationale: uma frase explicando as escolhas.`,
  template: `<brief>
{{brief}}
</brief>

<previous_steps>
{{previous}}
</previous_steps>

Defina a identidade visual.`,
  vars: (state) => ({
    brief: brief(state),
    previous: dataBlock({ segmento: requireState(state, "segment"), posicionamento: requireState(state, "positioning") }),
  }),
}
