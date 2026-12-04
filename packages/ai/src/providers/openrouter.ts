import { z } from "zod"
import { isFreeModel } from "../pricing"
import { LLMError, type LLMProvider, type StopReason, type StructuredRequest, type StructuredResponse } from "../provider"

/**
 * Adaptador OpenRouter (API compatível com Chat Completions). Útil para testes
 * sem custo com modelos gratuitos: o padrão `openrouter/free` escolhe um modelo
 * gratuito que suporte saída estruturada a cada chamada.
 *
 * A saída é pedida com `response_format: json_schema` e o JSON Schema também
 * vai no system, porque nem todo modelo respeita o formato. O pipeline valida
 * e repara a resposta de qualquer forma. A chave fica só no worker.
 */

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
export const DEFAULT_OPENROUTER_MODEL = "openrouter/free"

export interface OpenRouterProviderOptions {
  apiKey: string
  model?: string | undefined
  /** Teto de tokens de saída (modelos gratuitos costumam ter limites menores). */
  maxOutputTokens?: number | undefined
  /** Novas tentativas para 429/5xx/conexão (padrão 2). */
  maxRetries?: number | undefined
  timeoutMs?: number | undefined
  baseUrl?: string | undefined
  /** Injetável nos testes. */
  fetch?: typeof fetch | undefined
  /** Espera entre tentativas, injetável nos testes. */
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined
}

const completionSchema = z
  .object({
    model: z.string().optional(),
    choices: z
      .array(
        z
          .object({
            finish_reason: z.string().nullish(),
            native_finish_reason: z.string().nullish(),
            message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }).loose().nullish(),
            error: z.object({ message: z.string().optional(), code: z.union([z.number(), z.string()]).optional() }).loose().nullish(),
          })
          .loose(),
      )
      .default([]),
    usage: z
      .object({
        prompt_tokens: z.number().optional(),
        completion_tokens: z.number().optional(),
        cost: z.number().optional(),
        prompt_tokens_details: z.object({ cached_tokens: z.number().optional() }).loose().nullish(),
      })
      .loose()
      .nullish(),
    error: z.object({ message: z.string().optional(), code: z.union([z.number(), z.string()]).optional() }).loose().nullish(),
  })
  .loose()

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        reject(new LLMError("unknown", "Chamada ao provedor de IA abortada.", false))
      },
      { once: true },
    )
  })
}

function mapStop(finish: string | null | undefined, refusal: string | null | undefined): StopReason {
  if (refusal) return "refusal"
  if (finish === "stop") return "end_turn"
  if (finish === "length") return "max_tokens"
  if (finish === "content_filter") return "refusal"
  return "other"
}

function errorForStatus(status: number, detail: string): LLMError {
  const suffix = detail ? `: ${detail.slice(0, 300)}` : ""
  if (status === 401 || status === 403) return new LLMError("auth", `Chave do OpenRouter inválida ou sem permissão${suffix}`, false)
  if (status === 402) return new LLMError("auth", `OpenRouter sem créditos para este modelo (use um modelo gratuito)${suffix}`, false)
  if (status === 429) return new LLMError("rate_limited", `Limite de requisições do OpenRouter atingido${suffix}`, true)
  if (status === 408) return new LLMError("timeout", `Tempo esgotado no OpenRouter${suffix}`, true)
  if (status === 400 || status === 404 || status === 422) return new LLMError("invalid_request", `Requisição rejeitada pelo OpenRouter${suffix}`, false)
  if (status >= 500) return new LLMError("overloaded", `OpenRouter ou o modelo está indisponível${suffix}`, true)
  return new LLMError("unknown", `Erro do OpenRouter (${String(status)})${suffix}`, true)
}

/** Extrai o JSON da resposta: remove raciocínio exposto e cercas de código. */
export function extractJson(text: string): string {
  const withoutThinking = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(withoutThinking)
  const body = (fenced?.[1] ?? withoutThinking).trim()
  if (body.startsWith("{")) return body
  const start = body.indexOf("{")
  const end = body.lastIndexOf("}")
  return start >= 0 && end > start ? body.slice(start, end + 1) : body
}

export class OpenRouterProvider implements LLMProvider {
  readonly id = "openrouter"
  readonly model: string
  private readonly apiKey: string
  private readonly maxOutputTokens: number
  private readonly maxRetries: number
  private readonly timeoutMs: number
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>

  constructor(options: OpenRouterProviderOptions) {
    if (!options.apiKey) throw new LLMError("auth", "OPENROUTER_API_KEY não configurada.", false)
    this.apiKey = options.apiKey
    this.model = options.model ?? DEFAULT_OPENROUTER_MODEL
    this.maxOutputTokens = options.maxOutputTokens ?? 16_000
    this.maxRetries = options.maxRetries ?? 2
    this.timeoutMs = options.timeoutMs ?? 5 * 60 * 1000
    this.baseUrl = (options.baseUrl ?? OPENROUTER_BASE_URL).replace(/\/$/, "")
    this.fetchImpl = options.fetch ?? fetch
    this.sleep = options.sleep ?? defaultSleep
  }

  private body(request: StructuredRequest): Record<string, unknown> {
    const schema = z.toJSONSchema(request.schema, { unrepresentable: "any" })
    const system = `${request.system}\n\nFormato da resposta: um único objeto JSON válido que siga exatamente este JSON Schema, sem texto antes ou depois e sem cercas de código.\n${JSON.stringify(schema)}`
    const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
      { role: "system", content: system },
      { role: "user", content: request.user },
    ]
    if (request.repair) {
      messages.push(
        { role: "assistant", content: request.repair.previousOutput },
        {
          role: "user",
          content: `A resposta anterior não passou na validação:\n${request.repair.issues.map((i) => `- ${i}`).join("\n")}\n\nGere a resposta completa novamente, como um único objeto JSON, corrigindo esses pontos e mantendo todas as regras.`,
        },
      )
    }
    return {
      model: this.model,
      messages,
      max_tokens: Math.min(request.maxTokens, this.maxOutputTokens),
      temperature: 0.4,
      // Modelos com raciocínio gastam o limite de saída pensando e cortam o
      // JSON. Pouco raciocínio e fora da resposta; os demais ignoram o campo.
      reasoning: { effort: "low", exclude: true },
      response_format: { type: "json_schema", json_schema: { name: "resposta", strict: false, schema } },
      usage: { include: true },
    }
  }

  private async once(request: StructuredRequest): Promise<StructuredResponse> {
    const signals = [AbortSignal.timeout(this.timeoutMs)]
    if (request.signal) signals.push(request.signal)
    const started = performance.now()
    let res: Response
    try {
      res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "LeadStudio",
        },
        body: JSON.stringify(this.body(request)),
        signal: AbortSignal.any(signals),
      })
    } catch (err) {
      if (request.signal?.aborted) throw new LLMError("unknown", "Chamada ao provedor de IA abortada.", false, { cause: err })
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
        throw new LLMError("timeout", "Tempo esgotado no OpenRouter.", true, { cause: err })
      }
      throw new LLMError("unavailable", "Falha de conexão com o OpenRouter.", true, { cause: err })
    }

    const raw = await res.text()
    let json: unknown = null
    try {
      json = JSON.parse(raw)
    } catch {
      // Corpo não JSON: tratado abaixo pelo status.
    }
    const parsed = completionSchema.safeParse(json)
    if (!res.ok) throw errorForStatus(res.status, parsed.success ? (parsed.data.error?.message ?? "") : raw.slice(0, 200))
    if (!parsed.success) throw new LLMError("unknown", "Resposta do OpenRouter em formato inesperado.", true)

    const data = parsed.data
    const choice = data.choices[0]
    const upstream = data.error ?? choice?.error
    if (upstream) {
      const code = typeof upstream.code === "number" ? upstream.code : Number(upstream.code)
      throw errorForStatus(Number.isFinite(code) ? code : 502, upstream.message ?? "")
    }
    if (!choice) throw new LLMError("overloaded", "OpenRouter não devolveu resposta do modelo.", true)

    const content = choice.message?.content ?? ""
    const usage = data.usage
    const cost = usage?.cost
    return {
      text: extractJson(content),
      stopReason: mapStop(choice.finish_reason, choice.message?.refusal),
      model: (data.model ?? this.model).slice(0, 80),
      usage: {
        inputTokens: Math.max(0, (usage?.prompt_tokens ?? 0) - (usage?.prompt_tokens_details?.cached_tokens ?? 0)),
        outputTokens: usage?.completion_tokens ?? 0,
        cacheReadTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
        cacheWriteTokens: 0,
      },
      // Custo informado pelo OpenRouter; modelo gratuito configurado sem custo informado = zero.
      costMicros: typeof cost === "number" && cost >= 0 ? Math.ceil(cost * 1_000_000) : isFreeModel(this.model) ? 0 : undefined,
      latencyMs: performance.now() - started,
    }
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once(request)
      } catch (err) {
        if (!(err instanceof LLMError) || !err.retryable || attempt >= this.maxRetries || request.signal?.aborted) throw err
        await this.sleep(Math.min(30_000, 2_000 * 2 ** attempt), request.signal)
      }
    }
  }
}
