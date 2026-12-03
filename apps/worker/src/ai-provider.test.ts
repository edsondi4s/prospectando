import { describe, expect, it } from "vitest"
import { createAiProvider, selectedProvider } from "./ai-provider"
import { readWorkerEnv } from "./env"

const base = {
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxx",
  REDIS_URL: "redis://127.0.0.1:6379",
}
const OR_KEY = "sk-or-v1-0000000000000000000000"
const ANT_KEY = "sk-ant-000000000000000000000000"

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
})
