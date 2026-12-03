import { Redis } from "ioredis"
import { afterAll, describe, expect, it } from "vitest"
import {
  createGenerationQueue,
  enqueueGeneration,
  GENERATION_JOB_OPTIONS,
  readWorkerStatus,
  WORKER_HEARTBEAT_KEY,
  writeWorkerHeartbeat,
} from "./index"

class MemoryKV {
  readonly store = new Map<string, string>()
  get(key: string) {
    return Promise.resolve(this.store.get(key) ?? null)
  }
  set(key: string, value: string) {
    this.store.set(key, value)
    return Promise.resolve("OK")
  }
}

const ID = "6f1c1a4e-2b7d-4c1e-9a55-0d6c8f1b2a33"

describe("enfileiramento", () => {
  it("usa o id do generation_job como jobId e remove ao terminar", async () => {
    const added: unknown[][] = []
    await enqueueGeneration({ add: (...args: unknown[]) => (added.push(args), Promise.resolve({} as never)) } as never, ID)
    expect(added[0]).toEqual(["generate", { generationJobId: ID }, { ...GENERATION_JOB_OPTIONS, jobId: ID }])
  })

  it("rejeita ids inválidos", async () => {
    await expect(enqueueGeneration({ add: () => Promise.resolve({} as never) } as never, "x")).rejects.toThrow()
  })
})

describe("heartbeat do worker", () => {
  it("online enquanto o heartbeat é recente", async () => {
    const kv = new MemoryKV()
    expect(await readWorkerStatus(kv)).toEqual({ online: false })
    await writeWorkerHeartbeat(kv, { ai: true }, 1_000_000)
    expect(await readWorkerStatus(kv, 1_010_000)).toEqual({ online: true, ai: true, lastSeenAt: 1_000_000, provider: null, model: null, choosable: [] })
    await writeWorkerHeartbeat(kv, { ai: true, provider: "gemini", model: "gemini/gemini-flash-latest", choosable: ["gemini", "openrouter"] }, 1_000_000)
    expect(await readWorkerStatus(kv, 1_010_000)).toMatchObject({ provider: "gemini", model: "gemini/gemini-flash-latest", choosable: ["gemini", "openrouter"] })
    expect(await readWorkerStatus(kv, 1_000_000 + 61_000)).toEqual({ online: false })
  })

  it("ignora valor corrompido", async () => {
    const kv = new MemoryKV()
    kv.store.set(WORKER_HEARTBEAT_KEY, "{oops")
    expect(await readWorkerStatus(kv)).toEqual({ online: false })
  })
})

const redisUrl = process.env.REDIS_TEST_URL

describe.skipIf(!redisUrl)("fila no Redis real", () => {
  const url = redisUrl ?? ""
  const queue = createGenerationQueue(url)
  const redis = new Redis(url)
  afterAll(async () => {
    await queue.obliterate({ force: true })
    await queue.close()
    redis.disconnect()
  })

  it("enfileirar o mesmo job duas vezes não duplica", async () => {
    await enqueueGeneration(queue, ID)
    await enqueueGeneration(queue, ID)
    expect(await queue.getJobCounts("waiting")).toEqual({ waiting: 1 })
  })

  it("heartbeat com TTL no Redis", async () => {
    await writeWorkerHeartbeat(redis, { ai: false })
    expect(await readWorkerStatus(redis)).toMatchObject({ online: true, ai: false })
    expect(await redis.ttl(WORKER_HEARTBEAT_KEY)).toBeGreaterThan(0)
    await redis.del(WORKER_HEARTBEAT_KEY)
  })
})
