import "server-only"

import { createRateLimiter, type RateLimiter } from "@leadstudio/security/rate-limit"
import { headers } from "next/headers"
import { serverEnv } from "./env"
import { clientIp } from "./request"

let limiter: RateLimiter | null = null
let lastRedisWarning = 0

/** Avisa no log (no máximo 1 vez por minuto) que o Redis do REDIS_URL não responde. */
function warnRedisDown(error: Error) {
  const now = Date.now()
  if (now - lastRedisWarning < 60_000) return
  lastRedisWarning = now
  void import("./logger").then(({ logger }) =>
    logger.warn(
      { err: error.message },
      process.env.NODE_ENV === "production"
        ? "Redis indisponível: limites de acesso bloqueando requisições (fail-closed)"
        : "Redis indisponível (REDIS_URL): em desenvolvimento os limites de acesso ficam liberados. Suba o Redis ou remova REDIS_URL do .env.local",
    ),
  )
}

function getLimiter(): RateLimiter {
  if (!limiter) {
    const env = serverEnv()
    limiter = createRateLimiter({ redisUrl: env.REDIS_URL, nodeEnv: env.NODE_ENV, onRedisError: warnRedisDown })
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
  // Leitura de um site de referência (busca externa): poucas por usuário.
  reference: { limit: 10, windowMs: 10 * 60_000 },
  shareView: { limit: 120, windowMs: 60_000 },
  siteView: { limit: 300, windowMs: 60_000 },
  siteCollect: { limit: 240, windowMs: 60_000 },
  // Abrir o pagamento a partir do link do protótipo (público).
  checkout: { limit: 10, windowMs: 10 * 60_000 },
  proposal: { limit: 60, windowMs: 60 * 60_000 },
  // Formulário público "Crie seu site": poucos envios por IP.
  intake: { limit: 5, windowMs: 60 * 60_000 },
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
    const production = process.env.NODE_ENV === "production"
    // Em desenvolvimento o aviso de Redis fora do ar já sai (1x/min) em warnRedisDown.
    if (production) {
      const { logger } = await import("./logger")
      logger.error({ err: error, name }, "rate limiter indisponível")
    }
    return !production
  }
}
