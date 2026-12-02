import { describe, expect, it } from "vitest"
import { createRateLimiter } from "./rate-limit"

/**
 * Integração com Redis real. `REDIS_TEST_URL` é definido no CI (serviço Redis);
 * localmente: `redis-server --port 6390` e REDIS_TEST_URL=redis://127.0.0.1:6390.
 */
const url = process.env.REDIS_TEST_URL

describe.runIf(url)("RedisRateLimiter (Redis real)", () => {
  it("aceita a primeira chamada logo após criar o cliente (cold start)", async () => {
    const limiter = createRateLimiter({ redisUrl: url, nodeEnv: "production" })
    const key = `cold-${Date.now()}`
    await expect(limiter.consume(key, 2, 60_000)).resolves.toMatchObject({ success: true, remaining: 1 })
    await expect(limiter.consume(key, 2, 60_000)).resolves.toMatchObject({ success: true, remaining: 0 })
    await expect(limiter.consume(key, 2, 60_000)).resolves.toMatchObject({ success: false })
  })
})

describe("RedisRateLimiter sem Redis disponível", () => {
  it("falha rápido (fail-closed) em vez de aguardar indefinidamente", async () => {
    const limiter = createRateLimiter({ redisUrl: "redis://127.0.0.1:1", nodeEnv: "production" })
    const started = Date.now()
    await expect(limiter.consume("x", 5, 60_000)).rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(3_000)
  })
})
