import type { LLMProvider } from "@leadstudio/ai"
import { AnthropicProvider } from "@leadstudio/ai/anthropic"
import { GeminiProvider } from "@leadstudio/ai/gemini"
import { OpenRouterProvider } from "@leadstudio/ai/openrouter"
import type { WorkerEnv } from "./env"

export type AiProviderName = "anthropic" | "gemini" | "openrouter"

/** Prefixo dos modelos do Gemini escolhidos por geração (ex.: `gemini/gemini-flash-latest`). */
export const GEMINI_PREFIX = "gemini/"

/** Provedor escolhido: AI_PROVIDER explícito ou o primeiro com chave (Anthropic, Gemini, OpenRouter). */
export function selectedProvider(env: WorkerEnv): AiProviderName | null {
  if (env.AI_PROVIDER) return env.AI_PROVIDER
  if (env.ANTHROPIC_API_KEY) return "anthropic"
  if (env.GEMINI_API_KEY) return "gemini"
  if (env.OPENROUTER_API_KEY) return "openrouter"
  return null
}

const gemini = (env: WorkerEnv, key: string, model: string) =>
  new GeminiProvider({ apiKey: key, model, maxOutputTokens: env.GEMINI_MAX_TOKENS, freeTier: env.GEMINI_TIER === "free" })
const openrouter = (env: WorkerEnv, key: string, model: string) =>
  new OpenRouterProvider({ apiKey: key, model, maxOutputTokens: env.OPENROUTER_MAX_TOKENS })

/** Cria o provedor de IA do worker, ou null quando a chave do provedor escolhido falta. */
export function createAiProvider(env: WorkerEnv): LLMProvider | null {
  const name = selectedProvider(env)
  if (name === "anthropic" && env.ANTHROPIC_API_KEY) {
    return new AnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL })
  }
  if (name === "gemini" && env.GEMINI_API_KEY) return gemini(env, env.GEMINI_API_KEY, env.GEMINI_MODEL)
  if (name === "openrouter" && env.OPENROUTER_API_KEY) return openrouter(env, env.OPENROUTER_API_KEY, env.OPENROUTER_MODEL)
  return null
}

/** Provedores que aceitam escolher o modelo por geração (os que têm chave). */
export function choosableProviders(env: WorkerEnv): ("gemini" | "openrouter")[] {
  if (selectedProvider(env) === "anthropic") return []
  return [...(env.GEMINI_API_KEY ? (["gemini"] as const) : []), ...(env.OPENROUTER_API_KEY ? (["openrouter"] as const) : [])]
}

/**
 * Provedor para um modelo escolhido no pedido: `gemini/<modelo>` vai para o
 * Gemini; os demais ids (`fornecedor/modelo`) para o OpenRouter. Com a
 * Anthropic, ou sem a chave do provedor do id, devolve undefined e o
 * provedor padrão é usado.
 */
export function createModelProviderFactory(env: WorkerEnv): ((model: string) => LLMProvider | undefined) | undefined {
  const providers = choosableProviders(env)
  if (providers.length === 0) return undefined
  return (model) => {
    if (model.startsWith(GEMINI_PREFIX)) {
      return env.GEMINI_API_KEY ? gemini(env, env.GEMINI_API_KEY, model.slice(GEMINI_PREFIX.length)) : undefined
    }
    return env.OPENROUTER_API_KEY ? openrouter(env, env.OPENROUTER_API_KEY, model) : undefined
  }
}

/** O que o heartbeat publica sobre a IA (sem chaves). */
export function aiSummary(
  env: WorkerEnv,
  provider: LLMProvider | null,
): { ai: boolean; provider: string | null; model: string | null; choosable: string[] } {
  const name = provider ? selectedProvider(env) : null
  const model = provider ? (name === "gemini" ? `${GEMINI_PREFIX}${provider.model}` : provider.model) : null
  return { ai: provider !== null, provider: name, model, choosable: provider ? choosableProviders(env) : [] }
}
