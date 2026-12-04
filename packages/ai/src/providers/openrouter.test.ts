import { describe, expect, it } from "vitest"
import { z } from "zod"
import { LLMError, type StructuredRequest } from "../provider"
import { costMicros } from "../pricing"
import { extractJson, OpenRouterProvider } from "./openrouter"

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
  schema: z.object({ tagline: z.string() }),
  effort: "medium",
  maxTokens: 32_000,
}

const ok = (content: string, extra: Record<string, unknown> = {}) => ({
  status: 200,
  body: {
    model: "meta-llama/llama-3.3-70b-instruct:free",
    choices: [{ finish_reason: "stop", message: { content } }],
    usage: { prompt_tokens: 1200, completion_tokens: 300 },
    ...extra,
  },
})

const noSleep = () => Promise.resolve()

describe("OpenRouterProvider", () => {
  it("envia schema, teto de tokens e devolve JSON limpo com custo zero no modelo gratuito", async () => {
    const f = fakeFetch([ok('<think>pensando</think>```json\n{"tagline":"Pão fresco"}\n```')])
    const provider = new OpenRouterProvider({ apiKey: "sk-or-test", fetch: f.impl, sleep: noSleep })
    const res = await provider.generate(REQUEST)

    expect(res.text).toBe('{"tagline":"Pão fresco"}')
    expect(res.stopReason).toBe("end_turn")
    expect(res.costMicros).toBe(0)
    expect(res.usage).toMatchObject({ inputTokens: 1200, outputTokens: 300 })

    const call = f.calls[0]
    expect(call?.url).toBe("https://openrouter.ai/api/v1/chat/completions")
    expect((call?.init.headers as Record<string, string>).Authorization).toBe("Bearer sk-or-test")
    const body = JSON.parse(String(call?.init.body)) as Record<string, unknown>
    expect(body.model).toBe("openrouter/free")
    expect(body.max_tokens).toBe(16_000)
    expect(body.reasoning).toEqual({ effort: "low", exclude: true })
    expect(JSON.stringify(body.response_format)).toContain("tagline")
    expect(JSON.stringify(body.messages)).toContain("JSON Schema")
  })

  it("usa o custo informado pelo OpenRouter quando houver", async () => {
    const f = fakeFetch([ok('{"tagline":"x"}', { usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0021 } })])
    const res = await new OpenRouterProvider({ apiKey: "k", model: "openai/gpt-x", fetch: f.impl, sleep: noSleep }).generate(REQUEST)
    expect(res.costMicros).toBe(2100)
  })

  it("repete em 429 e depois responde", async () => {
    const f = fakeFetch([{ status: 429, body: { error: { message: "rate limited" } } }, ok('{"tagline":"x"}')])
    const res = await new OpenRouterProvider({ apiKey: "k", fetch: f.impl, sleep: noSleep }).generate(REQUEST)
    expect(res.text).toBe('{"tagline":"x"}')
    expect(f.calls).toHaveLength(2)
  })

  it("chave inválida não é repetida e vira erro de autenticação", async () => {
    const f = fakeFetch([{ status: 401, body: { error: { message: "No auth" } } }])
    const err = await new OpenRouterProvider({ apiKey: "k", fetch: f.impl, sleep: noSleep }).generate(REQUEST).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LLMError)
    expect((err as LLMError).code).toBe("auth")
    expect(f.calls).toHaveLength(1)
  })

  it("erro do modelo dentro de resposta 200 é tratado", async () => {
    const f = fakeFetch([
      { status: 200, body: { choices: [{ error: { code: 502, message: "upstream" } }] } },
      { status: 200, body: { choices: [{ error: { code: 502, message: "upstream" } }] } },
      { status: 200, body: { choices: [{ error: { code: 502, message: "upstream" } }] } },
    ])
    const err = await new OpenRouterProvider({ apiKey: "k", fetch: f.impl, sleep: noSleep }).generate(REQUEST).catch((e: unknown) => e)
    expect((err as LLMError).code).toBe("overloaded")
    expect(f.calls).toHaveLength(3)
  })

  it("resposta cortada por tamanho vira max_tokens", async () => {
    const f = fakeFetch([{ status: 200, body: { choices: [{ finish_reason: "length", message: { content: '{"tag' } }] } }])
    const res = await new OpenRouterProvider({ apiKey: "k", fetch: f.impl, sleep: noSleep }).generate(REQUEST)
    expect(res.stopReason).toBe("max_tokens")
  })

  it("exige chave", () => {
    expect(() => new OpenRouterProvider({ apiKey: "" })).toThrow(LLMError)
  })
})

describe("extractJson e preços", () => {
  it("recorta o objeto quando há texto em volta", () => {
    expect(extractJson('Aqui está: {"a":1} pronto')).toBe('{"a":1}')
  })
  it("modelos gratuitos não consomem orçamento", () => {
    const usage = { inputTokens: 1e6, outputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0 }
    expect(costMicros("deepseek/deepseek-chat:free", usage)).toBe(0)
    expect(costMicros("openrouter/free", usage)).toBe(0)
    expect(costMicros("modelo-desconhecido", usage)).toBeGreaterThan(0)
  })
})
