import { createLogger } from "@leadstudio/observability"
import {
  createGenerationQueue,
  enqueueGeneration,
  GENERATION_QUEUE,
  generationJobDataSchema,
  WORKER_HEARTBEAT_INTERVAL_MS,
  WORKER_HEARTBEAT_KEY,
  writeWorkerHeartbeat,
  type GenerationJobData,
} from "@leadstudio/queue"
import { Worker } from "bullmq"
import { Redis } from "ioredis"
import { aiSummary, createAiProvider, createModelProviderFactory } from "./ai-provider"
import { createClient } from "@supabase/supabase-js"
import { runDomainChecks } from "./domains"
import { readWorkerEnv } from "./env"
import { createMediaResolver } from "./media"
import { processGeneration } from "./processor"
import { createWorkerRpc } from "./rpc"

const env = readWorkerEnv()
const logger = createLogger({ service: "worker", level: env.LOG_LEVEL })
const rpc = createWorkerRpc(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)
const provider = createAiProvider(env)
const providerFor = createModelProviderFactory(env)
const media = createMediaResolver(env, (message, err) => logger.warn({ err }, message))
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3 })
// Sem ouvinte, cada falha de conexão vira "Unhandled error event"; a fila reconecta sozinha.
let lastRedisWarning = 0
redis.on("error", (err: Error) => {
  if (Date.now() - lastRedisWarning < 60_000) return
  lastRedisWarning = Date.now()
  logger.warn({ err: err.message }, "Redis indisponível (REDIS_URL); tentando reconectar")
})
const queue = createGenerationQueue(env.REDIS_URL)

const beat = () =>
  writeWorkerHeartbeat(redis, { ...aiSummary(env, provider), pid: process.pid }).catch((err: unknown) =>
    logger.error({ err }, "falha ao publicar heartbeat"),
  )
void beat()
const heartbeatTimer = setInterval(() => void beat(), WORKER_HEARTBEAT_INTERVAL_MS)

/** Reconciliador (ADR-004): re-enfileira jobs perdidos; o jobId evita duplicar. */
const reconcile = async () => {
  try {
    const ids = await rpc.orphans(env.STALE_AFTER_SECONDS, 50)
    for (const id of ids) await enqueueGeneration(queue, id)
    if (ids.length > 0) logger.info({ count: ids.length }, "jobs órfãos re-enfileirados")
  } catch (err) {
    logger.error({ err }, "falha no reconciliador")
  }
}
const reconcileTimer = setInterval(() => void reconcile(), 60_000)
void reconcile()

/** Domínios personalizados (DNS) e retenção das métricas dos sites. */
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const routing = {
  cname: env.SITES_CNAME_TARGET,
  ips: env.SITES_A_RECORDS?.split(",").map((ip) => ip.trim()),
}
const checkDomains = async () => {
  try {
    await runDomainChecks(admin, routing, (msg, extra) => logger.info(extra ?? {}, msg))
  } catch (err) {
    logger.error({ err }, "falha na verificação de domínios")
  }
}
const domainsTimer = setInterval(() => void checkDomains(), 30_000)
void checkDomains()
const purge = async () => {
  const { data, error } = await admin.rpc("purge_site_analytics")
  if (error) logger.error({ err: error }, "falha ao limpar métricas antigas")
  else if (Number(data) > 0) logger.info({ removed: data }, "métricas antigas removidas")
}
const purgeTimer = setInterval(() => void purge(), 6 * 3_600_000)
void purge()

let worker: Worker<GenerationJobData> | null = null
if (provider) {
  worker = new Worker<GenerationJobData>(
    GENERATION_QUEUE,
    async (job) => {
      const data = generationJobDataSchema.parse(job.data)
      const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
      return processGeneration({
        jobId: data.generationJobId,
        isLastAttempt,
        rpc,
        provider,
        providerFor,
        logger,
        media,
        staleAfterSeconds: env.STALE_AFTER_SECONDS,
      })
    },
    {
      connection: { url: env.REDIS_URL, maxRetriesPerRequest: null },
      concurrency: env.WORKER_CONCURRENCY,
      lockDuration: 60_000,
    },
  )
  worker.on("failed", (job, err) => logger.warn({ jobId: job?.id, err }, "tentativa falhou"))
  worker.on("error", (err) => logger.error({ err }, "erro no worker"))
  logger.info({ concurrency: env.WORKER_CONCURRENCY, provider: provider.id, model: provider.model }, "worker de geração iniciado")
} else {
  logger.warn("IA não configurada (falta GEMINI_API_KEY, OPENROUTER_API_KEY ou ANTHROPIC_API_KEY): a fila de geração não será consumida")
}

let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  logger.info({ signal }, "encerrando worker")
  clearInterval(heartbeatTimer)
  clearInterval(reconcileTimer)
  clearInterval(domainsTimer)
  clearInterval(purgeTimer)
  try {
    // Aguarda os jobs ativos terminarem (ou chegarem a um checkpoint).
    await worker?.close()
    await queue.close()
    await redis.del(WORKER_HEARTBEAT_KEY)
  } catch (err) {
    logger.error({ err }, "erro ao encerrar")
  } finally {
    redis.disconnect()
    process.exit(0)
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"))
process.on("SIGINT", () => void shutdown("SIGINT"))
