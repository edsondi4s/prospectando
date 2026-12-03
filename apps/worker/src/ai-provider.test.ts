import { describe, expect, it } from "vitest"
import { aiSummary, createAiProvider, createModelProviderFactory, selectedProvider } from "./ai-provider"
import { readWorkerEnv } from "./env"

const base = {
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxx",
  REDIS_URL: "redis://127.0.0.1:6379",
}
const OR_KEY = "sk-or-v1-0000000000000000000000"
const ANT_KEY = "sk-ant-000000000000000000000000"
const GEM_KEY = "AIzaSy00000000000000000000000000000"

describe("provedor de IA do worker", () => {
  it("sem chave, sem provedor", () => {
    const env = readWorkerEnv(base)
    expect(selectedProvider(env)).toBeNull()
    expect(createAiProvider(env)).toBeNull()
  })

  it("só OpenRouter: usa openrouter/free por padrão", () => {
    const provider = createAiProvider(readWorkerEnv({ ...base, OPENROUTER_API_KEY: OR_KEY }))
    expect(provider?.id).toBe("openrouter")
    expect(provider?.model).toBe("openrouter/free")
  })

  it("as duas chaves: Anthropic, a menos que AI_PROVIDER diga o contrário", () => {
    const both = { ...base, OPENROUTER_API_KEY: OR_KEY, ANTHROPIC_API_KEY: ANT_KEY }
    expect(createAiProvider(readWorkerEnv(both))?.id).toBe("anthropic")
    const forced = readWorkerEnv({ ...both, AI_PROVIDER: "openrouter", OPENROUTER_MODEL: "meta-llama/llama-3.3-70b-instruct:free" })
    expect(createAiProvider(forced)?.model).toBe("meta-llama/llama-3.3-70b-instruct:free")
  })

  it("AI_PROVIDER escolhido sem a chave correspondente não sobe a IA", () => {
    expect(createAiProvider(readWorkerEnv({ ...base, AI_PROVIDER: "openrouter", ANTHROPIC_API_KEY: ANT_KEY }))).toBeNull()
  })

  it("com OpenRouter, cada job pode usar outro modelo; o heartbeat informa provedor e modelo", () => {
    const env = readWorkerEnv({ ...base, OPENROUTER_API_KEY: OR_KEY })
    expect(createModelProviderFactory(env)?.("anthropic/claude-sonnet-4.5")?.model).toBe("anthropic/claude-sonnet-4.5")
    expect(createModelProviderFactory(env)?.("gemini/gemini-flash-latest")).toBeUndefined()
    expect(aiSummary(env, createAiProvider(env))).toEqual({ ai: true, provider: "openrouter", model: "openrouter/free", choosable: ["openrouter"] })
    const anthropic = readWorkerEnv({ ...base, ANTHROPIC_API_KEY: ANT_KEY })
    expect(createModelProviderFactory(anthropic)).toBeUndefined()
    expect(aiSummary(readWorkerEnv(base), null)).toEqual({ ai: false, provider: null, model: null, choosable: [] })
  })

  it("Gemini: vem antes do OpenRouter, e gemini/<modelo> escolhe o Gemini por geração", () => {
    const env = readWorkerEnv({ ...base, OPENROUTER_API_KEY: OR_KEY, GEMINI_API_KEY: GEM_KEY })
    const provider = createAiProvider(env)
    expect(provider?.id).toBe("gemini")
    expect(provider?.model).toBe("gemini-flash-latest")
    expect(aiSummary(env, provider)).toEqual({ ai: true, provider: "gemini", model: "gemini/gemini-flash-latest", choosable: ["gemini", "openrouter"] })
    const factory = createModelProviderFactory(env)
    expect(factory?.("gemini/gemini-flash-lite-latest")?.id).toBe("gemini")
    expect(factory?.("gemini/gemini-flash-lite-latest")?.model).toBe("gemini-flash-lite-latest")
    expect(factory?.("google/gemini-2.5-flash")?.id).toBe("openrouter")
    expect(() => readWorkerEnv({ ...base, GEMINI_API_KEY: GEM_KEY, GEMINI_MODEL: "Bad Model!" })).toThrow(/GEMINI_MODEL/)
  })
})
