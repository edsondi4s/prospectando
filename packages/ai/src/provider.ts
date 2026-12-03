import type { z } from "zod"

/**
 * Contrato de provedor de LLM (ADR-009). O pipeline depende só desta
 * interface; o adaptador Anthropic é o primeiro provedor real. Provedores
 * falsos existem apenas nos testes.
 */

export type Effort = "low" | "medium" | "high"

export interface StructuredRequest {
  /** Instruções fixas da etapa (versão do prompt). */
  system: string
  /** Mensagem do usuário com os dados delimitados. */
  user: string
  /** Schema da saída esperada; o adaptador o converte para o formato do provedor. */
  schema: z.ZodType
  effort: Effort
  maxTokens: number
  /** Mensagens extras para reparo (resposta anterior + erros de validação). */
  repair?: { previousOutput: string; issues: string[] } | undefined
  signal?: AbortSignal | undefined
}

export interface LLMUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export type StopReason = "end_turn" | "max_tokens" | "refusal" | "other"

export interface StructuredResponse {
  /** Texto bruto retornado (JSON esperado). */
  text: string
  stopReason: StopReason
  /** Modelo que efetivamente atendeu (pode diferir se houve fallback). */
  model: string
  usage: LLMUsage
  /** Custo informado pelo provedor, em micros de USD (ex.: OpenRouter). Ausente = calculado pela tabela de preços. */
  costMicros?: number | undefined
  latencyMs: number
}

export interface LLMProvider {
  readonly id: string
  readonly model: string
  generate(request: StructuredRequest): Promise<StructuredResponse>
}

export type LLMErrorCode =
  | "rate_limited"
  | "overloaded"
  | "unavailable"
  | "timeout"
  | "auth"
  | "invalid_request"
  | "unknown"

/** Erro do provedor, normalizado. `retryable` orienta o worker (backoff). */
export class LLMError extends Error {
  constructor(
    readonly code: LLMErrorCode,
    message: string,
    readonly retryable: boolean,
    options?: { cause?: unknown },
  ) {
    super(message, options)
    this.name = "LLMError"
  }
}
