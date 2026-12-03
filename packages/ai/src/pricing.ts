import type { LLMUsage } from "./provider"

/**
 * Preços em USD por milhão de tokens. Como 1 USD = 1.000.000 micros,
 * "USD por MTok" é numericamente igual a "micros por token".
 * Escrita em cache: 1,25× a entrada (TTL de 5 minutos).
 */
export interface ModelPricing {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export const PRICING: Readonly<Record<string, ModelPricing>> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
}

/**
 * Modelo desconhecido (ex.: atendido por fallback do servidor): cobra pelo
 * maior preço conhecido, para o orçamento nunca ser subestimado.
 */
const CONSERVATIVE: ModelPricing = Object.values(PRICING).reduce((max, p) => ({
  input: Math.max(max.input, p.input),
  output: Math.max(max.output, p.output),
  cacheRead: Math.max(max.cacheRead, p.cacheRead),
  cacheWrite: Math.max(max.cacheWrite, p.cacheWrite),
}))

const FREE: ModelPricing = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/** Modelos gratuitos do OpenRouter: sufixo `:free` ou o roteador `openrouter/free`. */
export function isFreeModel(model: string): boolean {
  return model.endsWith(":free") || model === "openrouter/free"
}

export function pricingFor(model: string): ModelPricing {
  if (isFreeModel(model)) return FREE
  const exact = PRICING[model]
  if (exact) return exact
  // IDs datados (ex.: modelo-AAAAMMDD) usam o preço do alias.
  const alias = PRICING[model.replace(/-\d{8}$/, "")]
  return alias ?? CONSERVATIVE
}

/** Custo da chamada em micros de USD (arredondado para cima). */
export function costMicros(model: string, usage: LLMUsage): number {
  const p = pricingFor(model)
  return Math.ceil(
    usage.inputTokens * p.input +
      usage.outputTokens * p.output +
      usage.cacheReadTokens * p.cacheRead +
      usage.cacheWriteTokens * p.cacheWrite,
  )
}
