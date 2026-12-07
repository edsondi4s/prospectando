import { Redis } from "ioredis"

export interface RateLimitResult {
  success: boolean
  limit: number
  remaining: number
  /** Epoch em milissegundos em que a janela atual libera nova requisição. */
  resetAt: number
}

export interface RateLimiter {
  /** Consome 1 unidade para `key` dentro da janela; `limit` requisições por `windowMs`. */
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult>
}

/**
 * Janela deslizante com sorted set no Redis (atômica via Lua).
 * Adequado a múltiplas instâncias da aplicação.
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
local allowed = 0
if count < limit then
  redis.call('ZADD', key, now, member)
  count = count + 1
  allowed = 1
end
redis.call('PEXPIRE', key, window)
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local reset = now + window
if oldest[2] then reset = tonumber(oldest[2]) + window end
return { allowed, count, reset }
`

export class RedisRateLimiter implements RateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = "rl:",
  ) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    // Conexão já caiu (não é a primeira conexão): falha na hora em vez de
    // esperar o timeout em cada requisição. Quem chama decide (fail-closed em produção).
    if (this.redis.status === "reconnecting" || this.redis.status === "close" || this.redis.status === "end") {
      throw new Error("Redis indisponível")
    }
    const now = Date.now()
    const member = `${now}:${Math.random().toString(36).slice(2)}`
    const raw = (await this.redis.eval(
      SLIDING_WINDOW_LUA,
      1,
      `${this.prefix}${key}`,
      now,
      windowMs,
      limit,
      member,
    )) as [number, number, number]
    const [allowed, count, reset] = raw
    return {
      success: allowed === 1,
      limit,
      remaining: Math.max(0, limit - count),
      resetAt: reset,
    }
  }
}

/**
 * Implementação em memória do processo. Válida apenas para desenvolvimento e
 * testes: não é compartilhada entre instâncias. `createRateLimiter` recusa
 * usá-la em produção.
 */
export class MemoryRateLimiter implements RateLimiter {
  private readonly hits = new Map<string, number[]>()

  constructor(private readonly now: () => number = Date.now) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = this.now()
    const recent = (this.hits.get(key) ?? []).filter((t) => t > now - windowMs)
    const allowed = recent.length < limit
    if (allowed) recent.push(now)
    this.hits.set(key, recent)
    const oldest = recent[0] ?? now
    return {
      success: allowed,
      limit,
      remaining: Math.max(0, limit - recent.length),
      resetAt: oldest + windowMs,
    }
  }
}

export interface RateLimiterConfig {
  redisUrl?: string | undefined
  nodeEnv?: string | undefined
  /**
   * Falha de conexão com o Redis. Sem ouvinte, o ioredis trata o evento como
   * erro não tratado (no Next, aparece como erro na tela a cada tentativa).
   */
  onRedisError?: ((error: Error) => void) | undefined
}

export function createRateLimiter(config: RateLimiterConfig): RateLimiter {
  if (config.redisUrl) {
    const redis = new Redis(config.redisUrl, {
      // Comandos emitidos durante a conexão inicial (cold start) aguardam na fila
      // em vez de falhar; os timeouts mantêm o fail-closed rápido se o Redis cair.
      enableOfflineQueue: true,
      connectTimeout: 2_000,
      commandTimeout: 1_000,
      maxRetriesPerRequest: 1,
      // Redis fora do ar: tenta reconectar com espera crescente (até 30 s).
      retryStrategy: (times) => Math.min(times * 500, 30_000),
    })
    redis.on("error", (error: Error) => config.onRedisError?.(error))
    return new RedisRateLimiter(redis)
  }
  if (config.nodeEnv === "production") {
    throw new Error("REDIS_URL é obrigatório em produção para rate limiting distribuído.")
  }
  return new MemoryRateLimiter()
}
