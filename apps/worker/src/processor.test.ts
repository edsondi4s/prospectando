import { GenerationError, LLMError, type LLMProvider, type StructuredResponse } from "@leadstudio/ai"
import { pino } from "pino"
import { describe, expect, it } from "vitest"
import { readWorkerEnv } from "./env"
import { failureMessage, modelOf, processGeneration, RetryLaterError } from "./processor"
import type { GenerationContextRow, WorkerRpc } from "./rpc"

const JOB = "6f1c1a4e-2b7d-4c1e-9a55-0d6c8f1b2a33"
const ORG = "0b5a3f7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"
const logger = pino({ level: "silent" })

const CONTEXT: GenerationContextRow = {
  job: { id: JOB, organization_id: ORG, status: "running", steps: {}, input: {}, attempts: 1, prototype_id: null },
  lead: { name: "Padaria Sol", phone_display: "(11) 99999-0001" },
  organization: { name: "Agência X" },
}

function fakeRpc(overrides: Partial<WorkerRpc> = {}) {
  const log: string[] = []
  const rpc: WorkerRpc = {
    claim: () => Promise.resolve({ attempts: 1 }),
    context: () => Promise.resolve(CONTEXT),
    checkpoint: () => Promise.resolve("running"),
    heartbeat: () => Promise.resolve("running"),
    recordCall: () => Promise.resolve(),
    budgetOk: () => Promise.resolve(true),
    persist: () => Promise.resolve("proto"),
    fail: (_id, code) => (log.push(`fail:${code}`), Promise.resolve()),
    release: (_id, code) => (log.push(`release:${code}`), Promise.resolve()),
    orphans: () => Promise.resolve([]),
    ...overrides,
  }
  return { rpc, log }
}

/** Provedor falso (somente testes): sempre falha com o erro informado. */
function failingProvider(err: Error): LLMProvider {
  return { id: "fake", model: "fake", generate: (): Promise<StructuredResponse> => Promise.reject(err) }
}

const base = { jobId: JOB, logger, staleAfterSeconds: 120 }

describe("processGeneration", () => {
  it("ignora job não reivindicado", async () => {
    const { rpc, log } = fakeRpc({ claim: () => Promise.resolve(null) })
    expect(await processGeneration({ ...base, rpc, provider: failingProvider(new Error("x")), isLastAttempt: false })).toBe("skipped")
    expect(log).toEqual([])
  })

  it("sem provedor configurado, falha com llm_auth", async () => {
    const { rpc, log } = fakeRpc()
    expect(await processGeneration({ ...base, rpc, provider: null, isLastAttempt: false })).toBe("failed")
    expect(log).toEqual(["fail:llm_auth"])
  })

  it("erro transitório devolve à fila e pede nova tentativa", async () => {
    const { rpc, log } = fakeRpc()
    const provider = failingProvider(new LLMError("overloaded", "529", true))
    await expect(processGeneration({ ...base, rpc, provider, isLastAttempt: false })).rejects.toBeInstanceOf(RetryLaterError)
    expect(log).toEqual(["release:llm_unavailable"])
  })

  it("na última tentativa, erro transitório vira falha definitiva", async () => {
    const { rpc, log } = fakeRpc()
    const provider = failingProvider(new LLMError("overloaded", "529", true))
    expect(await processGeneration({ ...base, rpc, provider, isLastAttempt: true })).toBe("failed")
    expect(log).toEqual(["fail:llm_unavailable"])
  })

  it("modelo escolhido no pedido usa o provedor desse modelo; falha mostra o detalhe", async () => {
    const messages: string[] = []
    const { rpc } = fakeRpc({
      context: () => Promise.resolve({ ...CONTEXT, job: { ...CONTEXT.job, input: { model: "google/gemini-2.5-flash" } } }),
      fail: (_id, _code, message) => (messages.push(message), Promise.resolve()),
    })
    const chosen: string[] = []
    const providerFor = (model: string) => {
      chosen.push(model)
      return failingProvider(new LLMError("invalid_request", "Requisição rejeitada pelo OpenRouter: model not found", false))
    }
    const result = await processGeneration({ ...base, rpc, provider: failingProvider(new Error("padrão não deveria rodar")), providerFor, isLastAttempt: false })
    expect(result).toBe("failed")
    expect(chosen).toEqual(["google/gemini-2.5-flash"])
    expect(messages[0]).toContain("model not found")
  })

  it("modelOf aceita só ids válidos; mensagem de formato sugere trocar de modelo", () => {
    expect(modelOf({ model: "openrouter/free" })).toBe("openrouter/free")
    expect(modelOf({ model: "x; drop" })).toBeUndefined()
    expect(modelOf(null)).toBeUndefined()
    const msg = failureMessage("llm_invalid_output", new GenerationError("llm_invalid_output", "A etapa copywriting não produziu saída válida após 3 tentativas."))
    expect(msg).toContain("Tentar com outro modelo")
    expect(msg).toContain("copywriting")
    expect(msg.length).toBeLessThanOrEqual(500)
    expect(failureMessage("budget_exceeded", new GenerationError("budget_exceeded", "x"))).toBe("O orçamento mensal de IA da organização foi atingido.")
  })

  it("lead removido falha sem chamar o LLM", async () => {
    const { rpc, log } = fakeRpc({ context: () => Promise.resolve({ ...CONTEXT, lead: null }) })
    expect(await processGeneration({ ...base, rpc, provider: failingProvider(new Error("não deveria")), isLastAttempt: false })).toBe("failed")
    expect(log).toEqual(["fail:lead_missing"])
  })

  it("cancelamento detectado pelo heartbeat aborta a chamada em andamento", async () => {
    const { rpc, log } = fakeRpc({ heartbeat: () => Promise.resolve("canceled") })
    const provider: LLMProvider = {
      id: "fake",
      model: "fake",
      generate: (req) =>
        new Promise((_, reject) => {
          req.signal?.addEventListener("abort", () => reject(new LLMError("unknown", "abortado", false)))
        }),
    }
    expect(await processGeneration({ ...base, rpc, provider, isLastAttempt: false, heartbeatMs: 5 })).toBe("canceled")
    expect(log).toEqual([])
  })
})

describe("readWorkerEnv", () => {
  it("lista variáveis ausentes sem expor valores", () => {
    expect(() => readWorkerEnv({ SUPABASE_SECRET_KEY: "segredo-muito-secreto-123" })).toThrow(/SUPABASE_URL, REDIS_URL/)
    try {
      readWorkerEnv({ SUPABASE_SECRET_KEY: "segredo-muito-secreto-123" })
    } catch (e) {
      expect(String(e)).not.toContain("segredo")
    }
  })

  it("aceita NEXT_PUBLIC_SUPABASE_URL e chave Anthropic opcional", () => {
    const env = readWorkerEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_SECRET_KEY: "sb_secret_0123456789abcdef",
      REDIS_URL: "redis://localhost:6379",
      ANTHROPIC_API_KEY: "",
    })
    expect(env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(env.ANTHROPIC_MODEL).toBe("claude-opus-5-5")
  })
})
