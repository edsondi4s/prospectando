import { segmentOutput } from "../../steps"
import { BASE_RULES, brief, dataBlock, leadData, requireState, type PromptDefinition } from "../shared"

export const segmentV1: PromptDefinition<"segment"> = {
  step: "segment",
  version: 1,
  effort: "low",
  maxTokens: 8000,
  schema: segmentOutput,
  system: `${BASE_RULES}

Etapa: segmento e público. Classifique o negócio em um segmento do catálogo (use "other" se nenhum servir) e descreva até três perfis de cliente realistas para um negócio local desse tipo.
- personas: nomes descritivos do perfil (ex.: "Família do bairro"), nunca nomes de pessoas.
- decisionFactors: o que pesa na escolha desse tipo de negócio.`,
  template: `<lead_data>
{{lead}}
</lead_data>

<brief>
{{brief}}
</brief>

<previous_steps>
{{previous}}
</previous_steps>

Defina o segmento e o público.`,
  vars: (state) => ({
    lead: leadData(state),
    brief: brief(state),
    previous: dataBlock({ analise: requireState(state, "analyze_lead") }),
  }),
}
