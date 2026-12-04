import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("./logger", () => ({ logger: { warn: () => undefined } }))

const { getModelCatalog, parseModels, recommend, resetModelCatalogCache } = await import("./openrouter-models")
const { generatorProblem } = await import("./generation")
const { getModelChoice } = await import("./model-choice")

const model = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  created: 1_700_000_000,
  context_length: 128_000,
  pricing: { prompt: "0.0000003", completion: "0.0000025" },
  supported_parameters: ["response_format", "structured_outputs", "max_tokens"],
  architecture: { output_modalities: ["text"] },
  ...extra,
})

const CATALOG = {
  data: [
    model("anthropic/claude-sonnet-4", { created: 1 }),
    model("anthropic/claude-sonnet-4.5", { created: 2 }),
    model("google/gemini-2.5-flash", { created: 5 }),
    model("google/gemini-2.5-flash-lite", { created: 9 }),
    model("google/gemini-2.5-flash-image", { created: 9, architecture: { output_modalities: ["image", "text"] } }),
    model("openai/gpt-5-mini"),
    model("meta-llama/llama-3.3-70b-instruct:free", { pricing: { prompt: "0", completion: "0" }, context_length: 65_000 }),
    model("qwen/qwen3-235b-a22b:free", { pricing: { prompt: "0", completion: "0" }, context_length: 131_000 }),
    model("mistral/sem-json", { supported_parameters: ["max_tokens"] }),
    model("x/imagem", { architecture: { output_modalities: ["image"] } }),
    model("google/lyria-3-pro-preview", { architecture: { output_modalities: ["text", "audio"] } }),
    model("google/lyria-3-sem-saidas", { architecture: {} }),
    model("openai/gpt-4o-audio-preview", { architecture: {} }),
    model("google/gemini-2.5-pro", { created: 7 }),
    model("mistralai/mistral-7b-instruct"),
    model("qwen/qwen3-coder"),
    model("openai/gpt-4o-search-preview"),
    model("meta-llama/llama-3.3-70b-instruct", { context_length: 8_000 }),
    model("nousresearch/hermes-3-405b"),
    model("x/preco-variavel", { pricing: { prompt: "-1", completion: "-1" } }),
    model("id inválido"),
  ],
}

describe("catálogo de modelos do OpenRouter", () => {
  beforeEach(() => resetModelCatalogCache())

  it("só modelos de texto com resposta estruturada e preço conhecido", () => {
    const ids = parseModels(CATALOG).map((m) => m.id)
    expect(ids).toContain("google/gemini-2.5-flash")
    expect(ids).not.toContain("mistral/sem-json")
    expect(ids).not.toContain("x/imagem")
    expect(ids).not.toContain("google/gemini-2.5-flash-image")
    expect(ids).not.toContain("google/lyria-3-pro-preview")
    expect(ids).not.toContain("google/lyria-3-sem-saidas")
    expect(ids).not.toContain("openai/gpt-4o-audio-preview")
    expect(ids).not.toContain("x/preco-variavel")
    expect(ids).not.toContain("id inválido")
    const free = parseModels(CATALOG).find((m) => m.id.endsWith(":free"))
    expect(free?.free).toBe(true)
    expect(parseModels(CATALOG).find((m) => m.id === "openai/gpt-5-mini")?.inputPerMillion).toBeCloseTo(0.3)
  })

  it("recomenda o mais novo de cada família e o gratuito com maior contexto", () => {
    const rec = recommend(parseModels(CATALOG)).map((r) => r.model.id)
    expect(rec).toEqual(["anthropic/claude-sonnet-4.5", "google/gemini-2.5-flash", "google/gemini-2.5-pro", "openai/gpt-5-mini", "qwen/qwen3-235b-a22b:free"])
  })

  it("marca como adequados para sites só famílias boas em JSON longo e português", () => {
    const forSites = parseModels(CATALOG).filter((m) => m.forSites).map((m) => m.id)
    expect(forSites).toEqual(expect.arrayContaining(["anthropic/claude-sonnet-4.5", "google/gemini-2.5-flash-lite", "google/gemini-2.5-pro", "openai/gpt-5-mini", "meta-llama/llama-3.3-70b-instruct:free"]))
    // Pequeno, de código, de busca, contexto curto ou família não avaliada.
    for (const id of ["mistralai/mistral-7b-instruct", "qwen/qwen3-coder", "openai/gpt-4o-search-preview", "meta-llama/llama-3.3-70b-instruct", "nousresearch/hermes-3-405b"]) {
      expect(forSites).not.toContain(id)
    }
  })

  it("busca uma vez e guarda em cache; falha sem cache devolve null", async () => {
    let calls = 0
    const ok = (() => {
      calls++
      return Promise.resolve(new Response(JSON.stringify(CATALOG), { status: 200 }))
    }) as typeof fetch
    expect((await getModelCatalog(ok, 1_000))?.models.length).toBeGreaterThan(3)
    await getModelCatalog(ok, 2_000)
    expect(calls).toBe(1)
    resetModelCatalogCache()
    const down = (() => Promise.reject(new Error("rede"))) as typeof fetch
    expect(await getModelCatalog(down, 3_000)).toBeNull()
  })
})

describe("diagnóstico do gerador", () => {
  it("explica cada causa e detecta a chave no lugar errado", () => {
    expect(generatorProblem({ online: true, ai: true, lastSeenAt: 1, provider: "openrouter", model: "openrouter/free", choosable: ["openrouter"] })).toBeNull()
    expect(generatorProblem({ online: false, reason: "no_redis" }, {})).toContain("REDIS_URL")
    expect(generatorProblem({ online: false, reason: "redis_error" }, {})).toContain("Memurai")
    expect(generatorProblem({ online: false }, {})).toContain("worker de geração não está rodando")
    const noKey = generatorProblem({ online: true, ai: false, lastSeenAt: 1, provider: null, model: null, choosable: [] }, { GEMINI_API_KEY: "AIza-x" })
    expect(noKey).toContain("apps/worker/.env.local")
    expect(noKey).toContain("só é lida pelo worker")
    expect(noKey).not.toContain("AIza-x")
    expect(noKey).toContain("GEMINI_API_KEY")
  })
})

describe("opções de modelo", () => {
  beforeEach(() => resetModelCatalogCache())

  it("com Gemini no worker, oferece os modelos gratuitos do Gemini como recomendados", async () => {
    const choice = await getModelChoice({ online: true, ai: true, lastSeenAt: 1, provider: "gemini", model: "gemini/gemini-flash-latest", choosable: ["gemini"] })
    expect(choice?.defaultModel).toBe("gemini/gemini-flash-latest")
    expect(choice?.recommended[0]?.id).toBe("gemini/gemini-flash-latest")
    expect(choice?.models.every((m) => m.free)).toBe(true)
  })

  it("com a Anthropic ou sem worker, não há escolha", async () => {
    expect(await getModelChoice({ online: true, ai: true, lastSeenAt: 1, provider: "anthropic", model: "x", choosable: [] })).toBeNull()
    expect(await getModelChoice({ online: false })).toBeNull()
  })
})
