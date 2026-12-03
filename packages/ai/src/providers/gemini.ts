import { z } from "zod"
import { LLMError, type LLMProvider, type StopReason, type StructuredRequest, type StructuredResponse } from "../provider"
import { defaultSleep, extractJson } from "./openrouter"

/**
 * Adaptador Google Gemini (API REST `generateContent`). A chave do Google AI
 * Studio tem nível gratuito, sem cartão, com limites por minuto e por dia que
 * variam por modelo (consulte o AI Studio). A chave fica só no worker.
 *
 * A saída é pedida com `responseMimeType: application/json` e
 * `responseJsonSchema`. O Gemini aceita só parte do JSON Schema, então o schema
 * enviado é reduzido às palavras-chave suportadas; o schema completo vai no
 * system e o pipeline valida, ajusta e repara a resposta de qualquer forma.
 */

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
/** Alias do Google para o Flash estável mais recente. */
export const DEFAULT_GEMINI_MODEL = "gemini-flash-latest"
export const GEMINI_MODEL_ID = /^[a-z0-9][a-z0-9.-]{2,80}$/

export interface GeminiProviderOptions {
  apiKey: string
  model?: string | undefined
  maxOutputTokens?: number | undefined
  /** Nível gratuito: custo registrado como zero. No pago, usa a tabela de preços. */
  freeTier?: boolean | undefined
  maxRetries?: number | undefined
  timeoutMs?: number | undefined
  baseUrl?: string | undefined
  /** Injetável nos testes. */
  fetch?: typeof fetch | undefined
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined
}

/** Palavras-chave de JSON Schema aceitas em `responseJsonSchema`. */
const SUPPORTED = new Set([
  "$id", "$defs", "$ref", "$anchor", "type", "format", "title", "description", "enum", "items", "prefixItems",
  "minItems", "maxItems", "minimum", "maximum", "anyOf", "oneOf", "properties", "additionalProperties", "required",
])

/** Reduz o JSON Schema ao subconjunto do Gemini (`const` vira `enum`). */
export function geminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(geminiSchema)
  if (typeof node !== "object" || node === null) return node
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(node)) {
    if (key === "const") out.enum = [value]
    else if (key === "properties" || key === "$defs") {
      out[key] = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, geminiSchema(v)]))
    } else if (SUPPORTED.has(key)) out[key] = typeof value === "object" ? geminiSchema(value) : value
  }
  return out
}

const errorBody = z.object({ error: z.object({ code: z.number().optional(), message: z.string().optional(), status: z.string().optional(), details: z.array(z.unknown()).optional() }).loose() }).loose()

const responseSchema = z
  .object({
    candidates: z
      .array(
        z
          .object({
            content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() }).loose()).default([]) }).loose().nullish(),
            finishReason: z.string().nullish(),
          })
          .loose(),
      )
      .default([]),
    promptFeedback: z.object({ blockReason: z.string().optional() }).loose().nullish(),
    usageMetadata: z
      .object({
        promptTokenCount: z.number().optional(),
        candidatesTokenCount: z.number().optional(),
        thoughtsTokenCount: z.number().optional(),
        cachedContentTokenCount: z.number().optional(),
      })
      .loose()
      .nullish(),
    modelVersion: z.string().optional(),
  })
  .loose()

function mapStop(finish: string | null | undefined): StopReason {
  if (finish === "STOP") return "end_turn"
  if (finish === "MAX_TOKENS") return "max_tokens"
  if (finish && ["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"].includes(finish)) return "refusal"
  return "other"
}

/** Espera sugerida pelo Google em 429 (`RetryInfo.retryDelay`, ex.: "37s"). */
function retryDelayMs(details: unknown[] | undefined): number | undefined {
  for (const d of details ?? []) {
    const delay = (d as { retryDelay?: unknown }).retryDelay
    if (typeof delay === "string") {
      const s = Number(/^(\d+(?:\.\d+)?)s$/.exec(delay)?.[1])
      if (Number.isFinite(s)) return s * 1000
    }
  }
  return undefined
}

class GeminiHttpError extends LLMError {
  constructor(code: ConstructorParameters<typeof LLMError>[0], message: string, retryable: boolean, readonly waitMs?: number) {
    super(code, message, retryable)
  }
}

function errorForStatus(status: number, detail: string, details?: unknown[]): LLMError {
  const suffix = detail ? `: ${detail.slice(0, 300)}` : ""
  if (status === 401 || status === 403) return new LLMError("auth", `Chave do Gemini inválida ou sem permissão${suffix}`, false)
  if (status === 429) {
    const wait = retryDelayMs(details)
    // Espera curta = limite por minuto (vale tentar de novo); sem ela ou longa = cota do dia.
    return new GeminiHttpError("rate_limited", `Limite de requisições do Gemini atingido${suffix}`, wait !== undefined && wait <= 60_000, wait)
  }
  if (status === 404) return new LLMError("invalid_request", `Modelo do Gemini não encontrado (confira GEMINI_MODEL)${suffix}`, false)
  if (status === 400) return new LLMError("invalid_request", `Requisição rejeitada pelo Gemini${suffix}`, false)
  if (status === 408 || status === 504) return new LLMError("timeout", `Tempo esgotado no Gemini${suffix}`, true)
  if (status >= 500) return new LLMError("overloaded", `Gemini indisponível no momento${suffix}`, true)
  return new LLMError("unknown", `Erro do Gemini (${String(status)})${suffix}`, true)
}

export class GeminiProvider implements LLMProvider {
  readonly id = "gemini"
  readonly model: string
  private readonly apiKey: string
  private readonly maxOutputTokens: number
  private readonly freeTier: boolean
  private readonly maxRetries: number
  private readonly timeoutMs: number
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  /** O modelo rejeitou o schema uma vez: segue só com "responda em JSON". */
  private schemaRejected = false

  constructor(options: GeminiProviderOptions) {
    if (!options.apiKey) throw new LLMError("auth", "GEMINI_API_KEY não configurada.", false)
    this.apiKey = options.apiKey
    this.model = options.model ?? DEFAULT_GEMINI_MODEL
    this.maxOutputTokens = options.maxOutputTokens ?? 32_000
    this.freeTier = options.freeTier ?? true
    this.maxRetries = options.maxRetries ?? 3
    this.timeoutMs = options.timeoutMs ?? 5 * 60 * 1000
    this.baseUrl = (options.baseUrl ?? GEMINI_BASE_URL).replace(/\/$/, "")
    this.fetchImpl = options.fetch ?? fetch
    this.sleep = options.sleep ?? defaultSleep
  }

  private body(request: StructuredRequest, withSchema: boolean): Record<string, unknown> {
    const schema = z.toJSONSchema(request.schema, { unrepresentable: "any" })
    const system = `${request.system}\n\nFormato da resposta: um único objeto JSON válido que siga exatamente este JSON Schema, sem texto antes ou depois e sem cercas de código.\n${JSON.stringify(schema)}`
    const contents: { role: "user" | "model"; parts: { text: string }[] }[] = [{ role: "user", parts: [{ text: request.user }] }]
    if (request.repair) {
      contents.push(
        { role: "model", parts: [{ text: request.repair.previousOutput }] },
        {
          role: "user",
          parts: [
            {
              text: `A resposta anterior não passou na validação:\n${request.repair.issues.map((i) => `- ${i}`).join("\n")}\n\nGere a resposta completa novamente, como um único objeto JSON, corrigindo esses pontos e mantendo todas as regras.`,
            },
          ],
        },
      )
    }
    return {
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: Math.min(request.maxTokens, this.maxOutputTokens),
        responseMimeType: "application/json",
        ...(withSchema ? { responseJsonSchema: geminiSchema(schema) } : {}),
      },
    }
  }

  private async once(request: StructuredRequest): Promise<StructuredResponse> {
    const signals = [AbortSignal.timeout(this.timeoutMs)]
    if (request.signal) signals.push(request.signal)
    const started = performance.now()
    const withSchema = !this.schemaRejected
    let res: Response
    try {
      res = await this.fetchImpl(`${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(this.body(request, withSchema)),
        signal: AbortSignal.any(signals),
      })
    } catch (err) {
      if (request.signal?.aborted) throw new LLMError("unknown", "Chamada ao provedor de IA abortada.", false, { cause: err })
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
        throw new LLMError("timeout", "Tempo esgotado no Gemini.", true, { cause: err })
      }
      throw new LLMError("unavailable", "Falha de conexão com o Gemini.", true, { cause: err })
    }

    const raw = await res.text()
    let json: unknown = null
    try {
      json = JSON.parse(raw)
    } catch {
      // Corpo não JSON: tratado pelo status.
    }
    if (!res.ok) {
      const err = errorBody.safeParse(json)
      const detail = err.success ? (err.data.error.message ?? "") : raw.slice(0, 200)
      // Schema recusado pelo modelo: repete uma vez pedindo só JSON (o schema segue no system).
      if (res.status === 400 && withSchema && /schema/i.test(detail)) {
        this.schemaRejected = true
        return this.once(request)
      }
      throw errorForStatus(res.status, detail, err.success ? err.data.error.details : undefined)
    }
    const parsed = responseSchema.safeParse(json)
    if (!parsed.success) throw new LLMError("unknown", "Resposta do Gemini em formato inesperado.", true)
    const data = parsed.data
    const usage = {
      inputTokens: Math.max(0, (data.usageMetadata?.promptTokenCount ?? 0) - (data.usageMetadata?.cachedContentTokenCount ?? 0)),
      // Raciocínio interno também é cobrado como saída.
      outputTokens: (data.usageMetadata?.candidatesTokenCount ?? 0) + (data.usageMetadata?.thoughtsTokenCount ?? 0),
      cacheReadTokens: data.usageMetadata?.cachedContentTokenCount ?? 0,
      cacheWriteTokens: 0,
    }
    const model = (data.modelVersion ?? this.model).slice(0, 80)
    const base = { model, usage, costMicros: this.freeTier ? 0 : undefined, latencyMs: performance.now() - started }
    if (data.promptFeedback?.blockReason) return { ...base, text: "", stopReason: "refusal" }
    const candidate = data.candidates[0]
    if (!candidate) throw new LLMError("overloaded", "Gemini não devolveu resposta do modelo.", true)
    const text = (candidate.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("")
    return { ...base, text: extractJson(text), stopReason: mapStop(candidate.finishReason) }
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once(request)
      } catch (err) {
        if (!(err instanceof LLMError) || !err.retryable || attempt >= this.maxRetries || request.signal?.aborted) throw err
        const wait = err instanceof GeminiHttpError && err.waitMs !== undefined ? err.waitMs + 1_000 : Math.min(30_000, 2_000 * 2 ** attempt)
        await this.sleep(wait, request.signal)
      }
    }
  }

  /** Verificação da chave e do modelo (diagnóstico), sem gerar conteúdo. */
  async check(signal?: AbortSignal): Promise<void> {
    let res: Response
    try {
      res = await this.fetchImpl(`${this.baseUrl}/models/${encodeURIComponent(this.model)}`, {
        headers: { "x-goog-api-key": this.apiKey },
        signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]),
      })
    } catch (err) {
      throw new LLMError("unavailable", "Falha de conexão com o Gemini.", true, { cause: err })
    }
    if (!res.ok) {
      const err = errorBody.safeParse(await res.json().catch(() => null))
      throw errorForStatus(res.status, err.success ? (err.data.error.message ?? "") : "")
    }
  }
}
