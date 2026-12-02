import { describe, expect, it } from "vitest"
import { createRateLimiter, MemoryRateLimiter } from "./rate-limit"

describe("MemoryRateLimiter", () => {
  it("limita dentro da janela e libera após expirar", async () => {
    let now = 1_000
    const rl = new MemoryRateLimiter(() => now)
    expect((await rl.consume("k", 2, 1_000)).success).toBe(true)
    const second = await rl.consume("k", 2, 1_000)
    expect(second.success).toBe(true)
    expect(second.remaining).toBe(0)
    expect((await rl.consume("k", 2, 1_000)).success).toBe(false)
    now = 2_001
    expect((await rl.consume("k", 2, 1_000)).success).toBe(true)
  })

  it("isola chaves", async () => {
    const rl = new MemoryRateLimiter()
    expect((await rl.consume("a", 1, 60_000)).success).toBe(true)
    expect((await rl.consume("b", 1, 60_000)).success).toBe(true)
    expect((await rl.consume("a", 1, 60_000)).success).toBe(false)
  })
})

describe("createRateLimiter", () => {
  it("recusa limiter em memória em produção", () => {
    expect(() => createRateLimiter({ nodeEnv: "production" })).toThrow(/REDIS_URL/)
  })
})
