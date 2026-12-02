import "server-only"

import { createGenerationQueue, enqueueGeneration, readWorkerStatus, type WorkerStatus } from "@leadstudio/queue"
import { Redis } from "ioredis"
import { serverEnv } from "./env"
import { logger } from "./logger"

/**
 * Integração do app web com a fila de geração (somente servidor). O app web
 * apenas ENFILEIRA e lê o heartbeat do worker; nunca chama o LLM nem detém
 * a chave do provedor.
 */
let queue: ReturnType<typeof createGenerationQueue> | null = null
let redis: Redis | null = null

function redisUrl(): string | undefined {
  return serverEnv().REDIS_URL
}

function getRedis(url: string): Redis {
  redis ??= new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false })
  return redis
}

export type GeneratorStatus = WorkerStatus | { online: false; reason: "no_redis" }

/** Estado do worker de geração (heartbeat no Redis). Falhas = indisponível. */
export async function getGeneratorStatus(): Promise<GeneratorStatus> {
  const url = redisUrl()
  if (!url) return { online: false, reason: "no_redis" }
  try {
    return await readWorkerStatus(getRedis(url))
  } catch (err) {
    logger.warn({ err }, "não foi possível ler o heartbeat do worker")
    return { online: false }
  }
}

export function generatorAvailable(status: GeneratorStatus): boolean {
  return status.online && status.ai
}

/**
 * Enfileira o job. Se o Redis falhar, o job continua "queued" no banco e o
 * reconciliador do worker o re-enfileira — por isso a falha só é registrada.
 */
export async function enqueue(generationJobId: string): Promise<boolean> {
  const url = redisUrl()
  if (!url) return false
  try {
    queue ??= createGenerationQueue(url)
    await enqueueGeneration(queue, generationJobId)
    return true
  } catch (err) {
    logger.error({ err, generationJobId }, "falha ao enfileirar geração; o reconciliador tentará novamente")
    return false
  }
}
