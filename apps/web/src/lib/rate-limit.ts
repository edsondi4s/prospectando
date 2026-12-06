import "server-only"

import { createRateLimiter, type RateLimiter } from "@leadstudio/security/rate-limit"
import { headers } from "next/headers"
import { serverEnv } from "./env"
import { clientIp } from "./request"

let limiter: RateLimiter | null = null

function getLimiter(): RateLimiter {
  if (!limiter) {
    const env = serverEnv()
    limiter = createRateLimiter({ redisUrl: env.REDIS_URL, nodeEnv: env.NODE_ENV })
  }
  return limiter
}

export const LIMITS = {
  signIn: { limit: 10, windowMs: 10 * 60_000 },
  signUp: { limit: 5, windowMs: 60 * 60_000 },
  passwordReset: { limit: 5, windowMs: 60 * 60_000 },
  mfaVerify: { limit: 10, windowMs: 10 * 60_000 },
  invite: { limit: 30, windowMs: 60 * 60_000 },
  mutation: { limit: 120, windowMs: 60_000 },
  prospecting: { limit: 30, windowMs: 10 * 60_000 },
  autocomplete: { limit: 120, windowMs: 60_000 },
  generation: { limit: 10, windowMs: 10 * 60_000 },
  shareView: { limit: 120, windowMs: 60_000 },
  siteView: { limit: 300, windowMs: 60_000 },
  siteCollect: { limit: 240, windowMs: 60_000 },
} as const

export type LimitName = keyof typeof LIMITS

/**
 * Consome uma unidade para o escopo informado (por IP e, opcionalmente, por
 * identificador adicional como e-mail ou usuário). Retorna false se excedido.
 * Falha do Redis bloqueia a operação (fail-closed) em produção.
 */
export async function checkRateLimit(name: LimitName, subject?: string): Promise<boolean> {
  const { limit, windowMs } = LIMITS[name]
  const ip = clientIp(await headers()) ?? "unknown"
  const keys = [`${name}:ip:${ip}`]
  if (subject) keys.push(`${name}:sub:${subject.toLowerCase()}`)
  try {
    const results = await Promise.all(keys.map((k) => getLimiter().consume(k, limit, windowMs)))
    return results.every((r) => r.success)
  } catch (error) {
    const { logger } = await import("./logger")
    logger.error({ err: error, name }, "rate limiter indisponível")
    return process.env.NODE_ENV !== "production"
  }
}
