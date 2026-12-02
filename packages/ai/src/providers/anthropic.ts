import Anthropic from "@anthropic-ai/sdk"
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod"
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages"
import { LLMError, type LLMProvider, type StopReason, type StructuredRequest, type StructuredResponse } from "../provider"

export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5"

/** Fallback no servidor: se o modelo recusar, o próprio provedor tenta o modelo de reserva. */
const FALLBACK_BETA = "server-side-fallback-2026-07-01"

export interface AnthropicProviderOptions {
  apiKey: string
  model?: string | undefined
  /** Tentativas automáticas do SDK para 429/5xx/conexão (padrão 2). */
  maxRetries?: number | undefined
  timeoutMs?: number | undefined
}

function mapStopReason(reason: string | null): StopReason {
  if (reason === "end_turn" || reason === "max_tokens" || reason === "refusal") return reason
  return "other"
}

function mapError(err: unknown): unknown {
  if (err instanceof Anthropic.RateLimitError) return new LLMError("rate_limited", "Limite de requisições do provedor de IA.", true, { cause: err })
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new LLMError("auth", "Credencial do provedor de IA inválida ou sem permissão.", false, { cause: err })
  }
  if (err instanceof Anthropic.BadRequestError || err instanceof Anthropic.UnprocessableEntityError || err instanceof Anthropic.NotFoundError) {
    return new LLMError("invalid_request", `Requisição rejeitada pelo provedor de IA: ${err.message}`, false, { cause: err })
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new LLMError("timeout", "Tempo esgotado no provedor de IA.", true, { cause: err })
  if (err instanceof Anthropic.APIUserAbortError) return new LLMError("unknown", "Chamada ao provedor de IA abortada.", false, { cause: err })
  if (err instanceof Anthropic.APIConnectionError) return new LLMError("unavailable", "Falha de conexão com o provedor de IA.", true, { cause: err })
  if (err instanceof Anthropic.InternalServerError) return new LLMError("overloaded", "Provedor de IA sobrecarregado ou indisponível.", true, { cause: err })
  if (err instanceof Anthropic.APIError) return new LLMError("unknown", `Erro do provedor de IA (${String(err.status)}).`, true, { cause: err })
  return err
}

/**
 * Adaptador Anthropic: saída estruturada (JSON Schema derivado do Zod da
 * etapa, validado de novo no pipeline), esforço por etapa, streaming (evita
 * timeouts em respostas longas) e fallback de recusa no servidor.
 */
export class AnthropicProvider implements LLMProvider {
  readonly id = "anthropic"
  readonly model: string
  private readonly client: Anthropic

  constructor(options: AnthropicProviderOptions) {
    if (!options.apiKey) throw new LLMError("auth", "ANTHROPIC_API_KEY não configurada.", false)
    this.model = options.model ?? DEFAULT_ANTHROPIC_MODEL
    this.client = new Anthropic({
      apiKey: options.apiKey,
      maxRetries: options.maxRetries ?? 2,
      timeout: options.timeoutMs ?? 10 * 60 * 1000,
    })
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    const { type, schema } = betaZodOutputFormat(request.schema)
    const messages: BetaMessageParam[] = [{ role: "user", content: request.user }]
    if (request.repair) {
      messages.push(
        { role: "assistant", content: request.repair.previousOutput },
        {
          role: "user",
          content: `A resposta anterior não passou na validação:\n${request.repair.issues.map((i) => `- ${i}`).join("\n")}\n\nGere a resposta completa novamente, corrigindo esses pontos e mantendo todas as regras.`,
        },
      )
    }

    const started = performance.now()
    try {
      const stream = this.client.beta.messages.stream(
        {
          model: this.model,
          max_tokens: request.maxTokens,
          system: request.system,
          messages,
          betas: [FALLBACK_BETA],
          fallbacks: "default",
          output_config: { effort: request.effort, format: { type, schema } },
        },
        { signal: request.signal },
      )
      const message = await stream.finalMessage()
      const text = message.content
        .filter((block): block is Extract<typeof block, { type: "text" }> => block.type === "text")
        .map((block) => block.text)
        .join("")
      return {
        text,
        stopReason: mapStopReason(message.stop_reason),
        model: message.model,
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
          cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
        },
        latencyMs: performance.now() - started,
      }
    } catch (err) {
      throw mapError(err)
    }
  }
}
