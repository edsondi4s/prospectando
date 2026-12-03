import type { LLMProvider } from "@leadstudio/ai"
import { AnthropicProvider } from "@leadstudio/ai/anthropic"
import { OpenRouterProvider } from "@leadstudio/ai/openrouter"
import type { WorkerEnv } from "./env"

export type AiProviderName = "anthropic" | "openrouter"

/** Provedor escolhido: AI_PROVIDER explícito ou o primeiro com chave (Anthropic, depois OpenRouter). */
export function selectedProvider(env: WorkerEnv): AiProviderName | null {
  if (env.AI_PROVIDER) return env.AI_PROVIDER
  if (env.ANTHROPIC_API_KEY) return "anthropic"
  if (env.OPENROUTER_API_KEY) return "openrouter"
  return null
}

/** Cria o provedor de IA do worker, ou null quando a chave do provedor escolhido falta. */
export function createAiProvider(env: WorkerEnv): LLMProvider | null {
  const name = selectedProvider(env)
  if (name === "anthropic" && env.ANTHROPIC_API_KEY) {
    return new AnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL })
  }
  if (name === "openrouter" && env.OPENROUTER_API_KEY) {
    return new OpenRouterProvider({ apiKey: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL, maxOutputTokens: env.OPENROUTER_MAX_TOKENS })
  }
  return null
}

/**
 * Provedor para um modelo escolhido no pedido. Só vale com o OpenRouter (a
 * mesma chave atende qualquer modelo); com a Anthropic devolve undefined e o
 * modelo do ambiente é usado.
 */
export function createModelProviderFactory(env: WorkerEnv): ((model: string) => LLMProvider) | undefined {
  const key = env.OPENROUTER_API_KEY
  if (selectedProvider(env) !== "openrouter" || !key) return undefined
  return (model) => new OpenRouterProvider({ apiKey: key, model, maxOutputTokens: env.OPENROUTER_MAX_TOKENS })
}

/** O que o heartbeat publica sobre a IA (sem chaves). */
export function aiSummary(env: WorkerEnv, provider: LLMProvider | null): { ai: boolean; provider: string | null; model: string | null } {
  return { ai: provider !== null, provider: provider ? selectedProvider(env) : null, model: provider?.model ?? null }
}
