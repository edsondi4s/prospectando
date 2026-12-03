import { describe, expect, it } from "vitest"
import { z } from "zod"
import { LLMError, type StructuredRequest } from "../provider"
import { GeminiProvider, geminiSchema } from "./gemini"

// fetch FALSO — existe apenas nos testes.
type Reply = { status: number; body: unknown }
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; init: RequestInit }[] = []
  const impl = ((url: string, init: RequestInit) => {
    calls.push({ url, init })
    const next = replies.shift() ?? { status: 500, body: {} }
    return Promise.resolve(new Response(JSON.stringify(next.body), { status: next.status }))
  }) as unknown as typeof fetch
  return { impl, calls }
}

const REQUEST: StructuredRequest = {
  system: "Regras",
  user: "<lead_data>{}</lead_data>",
  schema: z.object({ tagline: z.string().min(1).max(60), tone: z.literal("warm"), tags: z.array(z.string()).max(3) }).strict(),
  effort: "medium",
  maxTokens: 64_000,
}

const ok = (parts: { text: string; thought?: boolean }[], extra: Record<string, unknown> = {}) => ({
  status: 200,
  body: {
    candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, thoughtsTokenCount: 50 },
    modelVersion: "gemini-3.8-flash",
    ...extra,
  },
})

const noSleep = () => Promise.resolve()

describe("geminiSchema", () => {
  it("mantém só as palavras-chave aceitas e converte const em enum", () => {
    const out = geminiSchema(z.toJSONSchema(REQUEST.schema)) as Record<string, unknown>
    const text = JSON.stringify(out)
    expect(text).not.toContain("maxLength")
    expect(text).not.toContain("$schema")
    expect(text).toContain('"enum":["warm"]')
    expect(text).toContain('"maxItems":3')
    expect(out.additionalProperties).toBe(false)
  })
})

describe("GeminiProvider", () => {
  it("envia schema e chave no cabeçalho, ignora raciocínio e registra custo zero no nível gratuito", async () => {
    const f = fakeFetch([ok([{ text: "pensando", thought: true }, { text: '{"tagline":"Pão fresco","tone":"warm","tags":[]}' }])])
    const provider = new GeminiProvider({ apiKey: "AIza-test-key", fetch: f.impl, sleep: noSleep })
    const res = await provider.generate(REQUEST)

    expect(res.text).toBe('{"tagline":"Pão fresco","tone":"warm","tags":[]}')
    expect(res.stopReason).toBe("end_turn")
    expect(res.costMicros).toBe(0)
    expect(res.model).toBe("gemini-3.8-flash")
    expect(res.usage).toMatchObject({ inputTokens: 1200, outputTokens: 350 })

    const call = f.calls[0]
    expect(call?.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent")
    expect(call?.url).not.toContain("AIza")
    expect((call?.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIza-test-key")
    const body = JSON.parse(String(call?.init.body)) as { generationConfig: Record<string, unknown>; systemInstruction: unknown }
    expect(body.generationConfig.responseMimeType).toBe("application/json")
    expect(body.generationConfig.maxOutputTokens).toBe(32_000)
    expect(JSON.stringify(body.generationConfig.responseJsonSchema)).toContain("tagline")
    expect(JSON.stringify(body.systemInstruction)).toContain("JSON Schema")
  })

  it("no nível pago deixa o custo para a tabela de preços", async () => {
    const f = fakeFetch([ok([{ text: "{}" }])])
    const res = await new GeminiProvider({ apiKey: "k", freeTier: false, fetch: f.impl, sleep: noSleep }).generate(REQUEST)
    expect(res.costMicros).toBeUndefined()
  })

  it("inclui a resposta anterior e os erros no reparo", async () => {
    const f = fakeFetch([ok([{ text: "{}" }])])
    await new GeminiProvider({ apiKey: "k", fetch: f.impl, sleep: noSleep }).generate({ ...REQUEST, repair: { previousOutput: '{"x":1}', issues: ["tagline: obrigatório"] } })
    const body = JSON.parse(String(f.calls[0]?.init.body)) as { contents: { role: string }[] }
    expect(body.contents.map((c) => c.role)).toEqual(["user", "model", "user"])
    expect(JSON.stringify(body.contents)).toContain("tagline: obrigatório")
  })

  it("repete sem responseJsonSchema quando o modelo recusa o schema", async () => {
    const f = fakeFetch([{ status: 400, body: { error: { code: 400, message: "Invalid JSON schema: unsupported" } } }, ok([{ text: "{}" }])])
    const provider = new GeminiProvider({ apiKey: "k", fetch: f.impl, sleep: noSleep })
    await provider.generate(REQUEST)
    const second = JSON.parse(String(f.calls[1]?.init.body)) as { generationConfig: Record<string, unknown> }
    expect(second.generationConfig.responseJsonSchema).toBeUndefined()
    expect(second.generationConfig.responseMimeType).toBe("application/json")
  })

  it("espera o tempo indicado no limite por minuto e tenta de novo", async () => {
    const waits: number[] = []
    const f = fakeFetch([
      { status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "20s" }] } } },
      ok([{ text: "{}" }]),
    ])
    await new GeminiProvider({ apiKey: "k", fetch: f.impl, sleep: (ms) => { waits.push(ms); return Promise.resolve() } }).generate(REQUEST)
    expect(waits).toEqual([21_000])
  })

  it("cota do dia esgotada não é repetida", async () => {
    const f = fakeFetch([{ status: 429, body: { error: { code: 429, message: "Quota exceeded for requests per day" } } }])
    const err = await new GeminiProvider({ apiKey: "k", fetch: f.impl, sleep: noSleep }).generate(REQUEST).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LLMError)
    expect((err as LLMError).code).toBe("rate_limited")
    expect((err as LLMError).retryable).toBe(false)
    expect(f.calls).toHaveLength(1)
  })

  it("mapeia chave inválida, modelo inexistente, bloqueio e truncamento", async () => {
    const run = async (reply: Reply) => new GeminiProvider({ apiKey: "k", fetch: fakeFetch([reply]).impl, sleep: noSleep }).generate(REQUEST).catch((e: unknown) => e)
    expect(((await run({ status: 403, body: { error: { message: "API key not valid" } } })) as LLMError).code).toBe("auth")
    expect(((await run({ status: 404, body: { error: { message: "models/x is not found" } } })) as LLMError).message).toContain("GEMINI_MODEL")
    expect(((await run({ status: 200, body: { promptFeedback: { blockReason: "SAFETY" } } })) as { stopReason: string }).stopReason).toBe("refusal")
    const truncated = await run({ status: 200, body: { candidates: [{ content: { parts: [{ text: "{" }] }, finishReason: "MAX_TOKENS" }] } })
    expect((truncated as { stopReason: string }).stopReason).toBe("max_tokens")
  })
})
