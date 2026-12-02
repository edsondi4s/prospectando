import { z } from "zod"

/**
 * Validação centralizada das variáveis de ambiente.
 * Falta de configuração gera estado explícito ("não configurado"), nunca
 * valores substitutos silenciosos.
 */
const publicSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.url().transform((v) => v.replace(/\/$/, "")),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
})

const serverSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  REDIS_URL: z.string().regex(/^rediss?:\/\//).optional().or(z.literal("").transform(() => undefined)),
  EMAIL_PROVIDER: z.enum(["resend"]).optional().or(z.literal("").transform(() => undefined)),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  GOOGLE_PLACES_API_KEY: z.string().min(20).optional().or(z.literal("").transform(() => undefined)),
  /** Custo estimado por requisição Text Search (micro-dólares); ver docs/stages/ETAPA-3.md. */
  PLACES_COST_MICROS_PER_REQUEST: z.coerce.number().int().min(0).max(1_000_000).default(35_000),
})

const mapsSchema = z.object({
  NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: z.string().min(20),
  NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID: z.string().min(1).max(64),
})

export type MapsConfig = { apiKey: string; mapId: string }

/**
 * Mapa (Google Maps JS) é opcional: exige chave de navegador restrita por
 * referrer e um Map ID. Sem ambos, a região é informada apenas por texto.
 * Referências estáticas a process.env para inlining no bundle do cliente.
 */
export function mapsConfig(): MapsConfig | null {
  const parsed = mapsSchema.safeParse({
    NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY,
    NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID: process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID,
  })
  return parsed.success
    ? { apiKey: parsed.data.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY, mapId: parsed.data.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID }
    : null
}

export type PublicEnv = z.infer<typeof publicSchema>
export type ServerEnv = z.infer<typeof serverSchema>

export type EnvStatus = { ok: true; env: PublicEnv } | { ok: false; missing: string[] }

export function readPublicEnv(source: Record<string, string | undefined> = process.env): EnvStatus {
  const parsed = publicSchema.safeParse({
    NEXT_PUBLIC_APP_URL: source.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: source.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: source.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  })
  if (parsed.success) return { ok: true, env: parsed.data }
  const missing = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))]
  return { ok: false, missing }
}

/** Lança erro descritivo se a configuração pública estiver ausente. */
export function publicEnv(): PublicEnv {
  const status = readPublicEnv()
  if (!status.ok) {
    throw new Error(`Configuração ausente ou inválida: ${status.missing.join(", ")}`)
  }
  return status.env
}

export function serverEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  const env = serverSchema.parse(source)
  if (env.EMAIL_PROVIDER === "resend" && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
    throw new Error("EMAIL_PROVIDER=resend requer RESEND_API_KEY e EMAIL_FROM.")
  }
  return env
}
