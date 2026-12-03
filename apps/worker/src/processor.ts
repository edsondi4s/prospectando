import { GENERATION_ERROR_MESSAGES, GenerationError, runGeneration, type LLMProvider, type PipelineDeps } from "@leadstudio/ai"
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
  logger: Logger
  /** Busca de fotos/vídeo de banco licenciado (opcional). */
  media?: PipelineDeps["media"]
  staleAfterSeconds: number
  heartbeatMs?: number | undefined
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

  const provider = opts.provider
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
        media: opts.media,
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
    await rpc.fail(jobId, errorCode, GENERATION_ERROR_MESSAGES[errorCode])
    return "failed"
  } finally {
    clearInterval(beat)
  }
}
