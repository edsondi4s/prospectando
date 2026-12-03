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

export type GeneratorStatus = WorkerStatus | { online: false; reason: "no_redis" | "redis_error" }

/** Estado do worker de geração (heartbeat no Redis). Falhas = indisponível. */
export async function getGeneratorStatus(): Promise<GeneratorStatus> {
  const url = redisUrl()
  if (!url) return { online: false, reason: "no_redis" }
  try {
    return await readWorkerStatus(getRedis(url))
  } catch (err) {
    logger.warn({ err }, "não foi possível ler o heartbeat do worker")
    return { online: false, reason: "redis_error" }
  }
}

export function generatorAvailable(status: GeneratorStatus): boolean {
  return status.online && status.ai
}

/** Por que a geração com IA não está disponível e como resolver (null = disponível). */
export function generatorProblem(status: GeneratorStatus, env: Record<string, string | undefined> = process.env): string | null {
  if (status.online && status.ai) return null
  // Chave de IA colocada no app web por engano: ela só é lida pelo worker.
  const keyInWeb = Boolean(env.GEMINI_API_KEY || env.OPENROUTER_API_KEY || env.ANTHROPIC_API_KEY)
  const moveKey = keyInWeb
    ? " A chave de IA foi encontrada no apps/web/.env.local, mas ela só é lida pelo worker: mova GEMINI_API_KEY / OPENROUTER_API_KEY para apps/worker/.env.local e reinicie."
    : ""
  if (!status.online && "reason" in status && status.reason === "no_redis") {
    return `REDIS_URL não está configurado em apps/web/.env.local (use o mesmo valor do worker, ex.: redis://127.0.0.1:6379).${moveKey}`
  }
  if (!status.online && "reason" in status && status.reason === "redis_error") {
    return `Não foi possível conectar ao Redis do REDIS_URL. Verifique se o Redis (Memurai ou Docker) está ligado.${moveKey}`
  }
  if (!status.online) {
    return `O worker de geração não está rodando (ou usa outro Redis). Rode "pnpm dev" na raiz do projeto e veja no terminal se o worker iniciou sem erro; "pnpm worker:diagnose" mostra o que falta.${moveKey}`
  }
  return `O worker está rodando, mas sem chave de IA. Coloque GEMINI_API_KEY (grátis em aistudio.google.com) ou OPENROUTER_API_KEY em apps/worker/.env.local e reinicie o worker.${moveKey}`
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
