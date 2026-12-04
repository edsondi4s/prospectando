import {
  GENERATION_ERROR_MESSAGES,
  GenerationError,
  generationInputSchema,
  runGeneration,
  type GenerationErrorCode,
  type LLMProvider,
  type PipelineDeps,
} from "@leadstudio/ai"
import { defaultIdFactory } from "@leadstudio/site-schema"
import type { Logger } from "pino"
import type { WorkerRpc } from "./rpc"

export type ProcessOutcome = "succeeded" | "skipped" | "failed" | "canceled"

export interface ProcessOptions {
  jobId: string
  /** Última tentativa do BullMQ: erros transitórios viram falha definitiva. */
  isLastAttempt: boolean
  rpc: WorkerRpc
  /** null quando o provedor de LLM não está configurado. */
  provider: LLMProvider | null
  /** Provedor para o modelo escolhido no pedido (Gemini ou OpenRouter); sem ele, usa `provider`. */
  providerFor?: ((model: string) => LLMProvider | undefined) | undefined
  logger: Logger
  /** Busca de fotos/vídeo de banco licenciado para a organização do job (opcional). */
  media?: ((orgId: string) => PipelineDeps["media"]) | undefined
  staleAfterSeconds: number
  heartbeatMs?: number | undefined
}

/** Modelo escolhido no pedido (generation_jobs.input.model), se válido. */
export function modelOf(input: unknown): string | undefined {
  const parsed = generationInputSchema.safeParse(input ?? {})
  return parsed.success ? parsed.data.model : undefined
}

/** Erros em que o detalhe do provedor ajuda a corrigir (modelo inexistente, sem créditos, formato). Nunca contém a chave. */
const DETAILED: ReadonlySet<GenerationErrorCode> = new Set(["llm_auth", "llm_unavailable", "llm_invalid_output", "llm_truncated", "llm_refusal", "internal"])

export function failureMessage(code: GenerationErrorCode, err: GenerationError | null): string {
  const base = GENERATION_ERROR_MESSAGES[code]
  if (!err || !DETAILED.has(code) || !err.message || err.message === base) return base
  const hint = code === "llm_invalid_output" || code === "llm_truncated" ? " Modelos gratuitos falham com frequência nesta etapa; use “Tentar com outro modelo”." : ""
  return `${base}${hint} Detalhe: ${err.message}`.slice(0, 500)
}

/** Erro transitório: o job volta à fila no banco e o BullMQ tenta de novo com backoff. */
export class RetryLaterError extends Error {
  constructor(readonly errorCode: string, options?: { cause?: unknown }) {
    super(`Erro transitório (${errorCode}); nova tentativa agendada.`, options)
    this.name = "RetryLaterError"
  }
}

/**
 * Processa um generation_job: reivindica, executa/retoma o pipeline mantendo
 * heartbeat (que também detecta cancelamento) e registra o resultado.
 */
export async function processGeneration(opts: ProcessOptions): Promise<ProcessOutcome> {
  const { jobId, rpc, logger } = opts
  const log = logger.child({ jobId })

  const claimed = await rpc.claim(jobId, opts.staleAfterSeconds)
  if (!claimed) {
    log.info("job não reivindicado (concluído, cancelado ou em execução em outro worker)")
    return "skipped"
  }
  if (!opts.provider) {
    await rpc.fail(jobId, "llm_auth", GENERATION_ERROR_MESSAGES.llm_auth)
    return "failed"
  }

  const ctx = await rpc.context(jobId)
  if (!ctx?.lead) {
    await rpc.fail(jobId, "lead_missing", GENERATION_ERROR_MESSAGES.lead_missing)
    return "failed"
  }

  const abort = new AbortController()
  const beat = setInterval(() => {
    rpc.heartbeat(jobId).then(
      (status) => {
        if (status !== "running") abort.abort()
      },
      (err: unknown) => log.warn({ err }, "falha ao renovar heartbeat"),
    )
  }, opts.heartbeatMs ?? 30_000)
  beat.unref()

  const chosen = modelOf(ctx.job.input)
  const provider = (chosen && opts.providerFor?.(chosen)) || opts.provider
  log.info({ provider: provider.id, model: provider.model }, "geração iniciada")
  const started = Date.now()
  try {
    const result = await runGeneration(
      {
        jobId,
        organizationName: ctx.organization.name,
        lead: ctx.lead,
        input: ctx.job.input,
        guidelines: ctx.job.guidelines,
        steps: ctx.job.steps,
      },
      {
        provider,
        checkpoint: (step, output) => rpc.checkpoint(jobId, step, output),
        recordCall: (call) => rpc.recordCall(jobId, call),
        budgetOk: () => rpc.budgetOk(ctx.job.organization_id),
        persist: (document) => rpc.persist(jobId, document),
        newId: defaultIdFactory(),
        signal: abort.signal,
        onStep: (step, phase) => log.debug({ step, phase }, "etapa"),
        media: opts.media?.(ctx.job.organization_id),
      },
    )
    log.info({ prototypeId: result.prototypeId, score: result.audit.score, ms: Date.now() - started }, "geração concluída")
    return "succeeded"
  } catch (err) {
    if (abort.signal.aborted || (err instanceof GenerationError && err.code === "canceled")) {
      log.info("geração cancelada")
      return "canceled"
    }
    const gen = err instanceof GenerationError ? err : null
    const errorCode = gen?.code ?? "internal"
    const retryable = gen ? gen.retryable : true
    log.warn({ err, errorCode, retryable, attempt: claimed.attempts }, "geração falhou")
    if (retryable && !opts.isLastAttempt) {
      await rpc.release(jobId, errorCode)
      throw new RetryLaterError(errorCode, { cause: err })
    }
    await rpc.fail(jobId, errorCode, failureMessage(errorCode, gen))
    return "failed"
  } finally {
    clearInterval(beat)
  }
}
