import "server-only"

import type { ModelChoice } from "@/components/generation/generation-panel"
import type { GeneratorStatus } from "./generation"
import { getModelCatalog } from "./openrouter-models"

/**
 * Modelos do Gemini oferecidos quando o worker tem GEMINI_API_KEY. São aliases
 * do Google que apontam para a versão estável mais recente; outro id pode ser
 * digitado em "Outro".
 */
export const GEMINI_CHOICES = [
  { id: "gemini/gemini-flash-latest", name: "Gemini Flash (Google AI Studio)", why: "Gratuito com a chave do Google AI Studio; bom em JSON e em português. Recomendado para gerar sem custo." },
  { id: "gemini/gemini-flash-lite-latest", name: "Gemini Flash-Lite (Google AI Studio)", why: "Gratuito, mais rápido e com cota diária maior que o Flash; textos um pouco mais simples." },
] as const

export const isGeminiChoice = (model: string) => model.startsWith("gemini/")

/** Opções de modelo para o pedido de geração (null = provedor sem escolha, ex.: Anthropic). */
export async function getModelChoice(status: GeneratorStatus): Promise<ModelChoice | null> {
  if (!status.online || status.choosable.length === 0) return null
  const gemini = status.choosable.includes("gemini")
  const catalog = status.choosable.includes("openrouter") ? await getModelCatalog() : null
  const geminiModels = gemini ? GEMINI_CHOICES.map((m) => ({ id: m.id, name: m.name, free: true, inputPerMillion: 0, outputPerMillion: 0 })) : []
  return {
    defaultModel: status.model,
    // Só os adequados para sites (o catálogo inteiro tem centenas, muitos inúteis aqui);
    // outro id continua aceito em "Outro (digitar o id)".
    models: [
      ...geminiModels,
      ...(catalog?.models
        .filter((m) => m.forSites)
        .sort((a, b) => a.inputPerMillion + a.outputPerMillion - (b.inputPerMillion + b.outputPerMillion) || a.name.localeCompare(b.name, "pt-BR"))
        .map((m) => ({ id: m.id, name: m.name, free: m.free, inputPerMillion: m.inputPerMillion, outputPerMillion: m.outputPerMillion })) ?? []),
    ],
    recommended: [
      ...(gemini ? GEMINI_CHOICES.map((m) => ({ id: m.id, why: m.why })) : []),
      ...(catalog?.recommended.map((r) => ({ id: r.model.id, why: r.why })) ?? []),
    ],
  }
}
