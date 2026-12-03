import { Queue, type JobsOptions } from "bullmq"
import { z } from "zod"

/**
 * Fila de geração (ADR-004): o BullMQ/Redis é só transporte; a fonte da
 * verdade é generation_jobs no Postgres. O `jobId` do BullMQ é o id do
 * generation_job, então enfileirar duas vezes o mesmo job não duplica a
 * execução, e o reconciliador do worker pode re-enfileirar órfãos com
 * segurança.
 */
export const GENERATION_QUEUE = "site-generation"

export const generationJobDataSchema = z.object({ generationJobId: z.uuid() }).strict()
export type GenerationJobData = z.infer<typeof generationJobDataSchema>

/** Tentativas para erros transitórios (429/5xx/rede), com backoff exponencial. */
export const GENERATION_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential", delay: 15_000 },
  // Removidos ao terminar: liberam o jobId para "tentar novamente" (retry_generation).
  removeOnComplete: true,
  removeOnFail: true,
} as const satisfies JobsOptions

export function createGenerationQueue(redisUrl: string): Queue<GenerationJobData> {
  return new Queue<GenerationJobData>(GENERATION_QUEUE, {
    connection: { url: redisUrl, maxRetriesPerRequest: 3, enableOfflineQueue: false },
  })
}

export async function enqueueGeneration(queue: Pick<Queue<GenerationJobData>, "add">, generationJobId: string): Promise<void> {
  const data = generationJobDataSchema.parse({ generationJobId })
  await queue.add("generate", data, { ...GENERATION_JOB_OPTIONS, jobId: data.generationJobId })
}

// ---------------------------------------------------------------------------
// Heartbeat do worker: permite à interface mostrar "gerador indisponível".
// ---------------------------------------------------------------------------

export const WORKER_HEARTBEAT_KEY = "leadstudio:worker:heartbeat"
export const WORKER_HEARTBEAT_TTL_SECONDS = 60
export const WORKER_HEARTBEAT_INTERVAL_MS = 20_000

const heartbeatSchema = z.object({
  at: z.number().int(),
  /** O worker tem um provedor de LLM configurado. */
  ai: z.boolean(),
  pid: z.number().int().optional(),
  /** Provedor de IA em uso ("openrouter", "anthropic") e o modelo padrão. */
  provider: z.string().max(40).nullish(),
  model: z.string().max(120).nullish(),
  /** Provedores que aceitam escolher o modelo por geração ("gemini", "openrouter"). */
  choosable: z.array(z.string().max(40)).max(5).nullish(),
})
export type WorkerHeartbeat = z.infer<typeof heartbeatSchema>

interface KeyValue {
  get(key: string): Promise<string | null>
  set(key: string, value: string, mode: "EX", seconds: number): Promise<unknown>
}

export async function writeWorkerHeartbeat(redis: KeyValue, beat: Omit<WorkerHeartbeat, "at">, now = Date.now()): Promise<void> {
  await redis.set(WORKER_HEARTBEAT_KEY, JSON.stringify({ ...beat, at: now }), "EX", WORKER_HEARTBEAT_TTL_SECONDS)
}

export type WorkerStatus =
  | { online: false }
  | { online: true; ai: boolean; lastSeenAt: number; provider: string | null; model: string | null; choosable: string[] }

export async function readWorkerStatus(redis: KeyValue, now = Date.now()): Promise<WorkerStatus> {
  const raw = await redis.get(WORKER_HEARTBEAT_KEY)
  if (!raw) return { online: false }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { online: false }
  }
  const beat = heartbeatSchema.safeParse(parsed)
  if (!beat.success || now - beat.data.at > WORKER_HEARTBEAT_TTL_SECONDS * 1000) return { online: false }
  return { online: true, ai: beat.data.ai, lastSeenAt: beat.data.at, provider: beat.data.provider ?? null, model: beat.data.model ?? null, choosable: beat.data.choosable ?? [] }
}
