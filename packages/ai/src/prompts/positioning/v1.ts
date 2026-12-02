import { positioningOutput } from "../../steps"
import { BASE_RULES, brief, dataBlock, leadData, requireState, type PromptDefinition } from "../shared"

export const positioningV1: PromptDefinition<"positioning"> = {
  step: "positioning",
  version: 1,
  effort: "medium",
  maxTokens: 10000,
  schema: positioningOutput,
  system: `${BASE_RULES}

Etapa: posicionamento. Defina como o site deve apresentar o negócio.
- valueProposition e tagline: claras, específicas para o tipo de negócio e a cidade quando conhecida; sem superlativos vazios ("o melhor", "número 1").
- commitments: promessas de atitude que qualquer negócio sério pode cumprir (ex.: "Resposta rápida pelo WhatsApp"), nunca afirmações verificáveis inventadas.
- primaryCta: "whatsapp" ou "phone" só se houver telefone em <lead_data>; caso contrário "contact".
- wordsToAvoid: termos que soariam falsos ou genéricos para este negócio.`,
  template: `<lead_data>
{{lead}}
</lead_data>

<brief>
{{brief}}
</brief>

<previous_steps>
{{previous}}
</previous_steps>

Defina o posicionamento.`,
  vars: (state) => ({
    lead: leadData(state),
    brief: brief(state),
    previous: dataBlock({ analise: requireState(state, "analyze_lead"), segmento: requireState(state, "segment") }),
  }),
  check: (out, state) => {
    const issues: string[] = []
    if ((out.primaryCta === "whatsapp" || out.primaryCta === "phone") && !state.lead.phone_display) {
      issues.push(`primaryCta "${out.primaryCta}" exige telefone, e o lead não tem telefone. Use "contact".`)
    }
    return issues
  },
}
