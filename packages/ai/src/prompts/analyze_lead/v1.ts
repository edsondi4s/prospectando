import { analyzeLeadOutput } from "../../steps"
import { BASE_RULES, brief, leadData, type PromptDefinition } from "../shared"

export const analyzeLeadV1: PromptDefinition<"analyze_lead"> = {
  step: "analyze_lead",
  version: 1,
  effort: "low",
  maxTokens: 8000,
  schema: analyzeLeadOutput,
  system: `${BASE_RULES}

Etapa: análise do lead. Entenda o negócio a partir dos dados disponíveis.
- knownFacts: somente fatos presentes em <lead_data>, reescritos de forma curta.
- probableOfferings: produtos ou serviços típicos desse tipo de negócio. São hipóteses para orientar o texto, não fatos.
- dataGaps: o que falta saber para um site completo (ex.: horários, fotos, lista de serviços).
- summary, targetAudience e localContext: em português, objetivos, sem exageros.`,
  template: `<lead_data>
{{lead}}
</lead_data>

<brief>
{{brief}}
</brief>

Analise o negócio descrito em <lead_data>.`,
  vars: (state) => ({ lead: leadData(state), brief: brief(state) }),
}
