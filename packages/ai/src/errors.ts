/**
 * Erros do pipeline de geração. `code` é persistido em
 * generation_jobs.error_code e traduzido na interface.
 */
export type GenerationErrorCode =
  | "budget_exceeded"
  | "canceled"
  | "llm_refusal"
  | "llm_truncated"
  | "llm_invalid_output"
  | "llm_unavailable"
  | "llm_auth"
  | "validation_failed"
  | "lead_missing"
  | "internal"

export class GenerationError extends Error {
  constructor(
    readonly code: GenerationErrorCode,
    message: string,
    /** Se verdadeiro, o worker pode tentar de novo (com backoff). */
    readonly retryable = false,
    options?: { cause?: unknown },
  ) {
    super(message, options)
    this.name = "GenerationError"
  }
}

/** Mensagens exibidas ao usuário (sem detalhes internos). */
export const GENERATION_ERROR_MESSAGES: Record<GenerationErrorCode, string> = {
  budget_exceeded: "O orçamento mensal de IA da organização foi atingido.",
  canceled: "Geração cancelada.",
  llm_refusal: "O modelo recusou gerar o conteúdo para este lead.",
  llm_truncated: "A resposta do modelo foi interrompida antes do fim.",
  llm_invalid_output: "O modelo não produziu um conteúdo válido após novas tentativas.",
  llm_unavailable: "O provedor de IA está indisponível no momento.",
  llm_auth: "A integração com o provedor de IA não está configurada corretamente.",
  validation_failed: "O site gerado não passou na validação de qualidade.",
  lead_missing: "O lead desta geração não existe mais.",
  internal: "Erro interno na geração.",
}
