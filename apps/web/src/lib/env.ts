import { z } from "zod"
import { resolveAppUrl } from "./app-url"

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
  /** Instâncias do OpenStreetMap usadas na prospecção (padrão: públicas). Somente https. */
  OVERPASS_URL: z.url({ protocol: /^https$/ }).optional().or(z.literal("").transform(() => undefined)),
  NOMINATIM_URL: z.url({ protocol: /^https$/ }).optional().or(z.literal("").transform(() => undefined)),
  /**
   * Bancos de fotos e vídeos licenciados (opcionais; só no servidor). Usados
   * no site por modelo pronto e na busca do editor, nesta ordem de preferência.
   */
  UNSPLASH_ACCESS_KEY: z.string().min(20).max(200).optional().or(z.literal("").transform(() => undefined)),
  UNSPLASH_APP_NAME: z.string().regex(/^[a-z0-9_-]{1,40}$/i).default("leadstudio"),
  /**
   * Chave (32 bytes em base64) que cifra os links de compartilhamento para a
   * organização copiar de novo. Sem ela, o link completo só aparece na criação.
   * Gere com: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   */
  /**
   * Organização dona da landing page do LeadStudio ("/"): os administradores
   * dela configuram pixels, scripts e métricas da landing, e os planos ativos
   * dela aparecem na seção de preços.
   */
  LANDING_ORG_SLUG: z.string().regex(/^[a-z0-9-]{2,64}$/).optional().or(z.literal("").transform(() => undefined)),
  /** Domínio raiz dos subdomínios dos sites publicados (lido também pelo proxy). */
  SITES_ROOT_DOMAIN: z.string().regex(/^[a-z0-9.-]{3,253}$/).optional().or(z.literal("").transform(() => undefined)),
  /** Destino CNAME dos domínios personalizados (instruções de DNS). */
  SITES_CNAME_TARGET: z.string().regex(/^[a-z0-9.-]{4,253}$/).optional().or(z.literal("").transform(() => undefined)),
  SITES_A_RECORDS: z
    .string()
    .regex(/^\d{1,3}(\.\d{1,3}){3}(,\s*\d{1,3}(\.\d{1,3}){3})*$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /**
   * Cadastro automático dos domínios personalizados no projeto da Vercel
   * (API oficial). Só no servidor. Sem token/projeto, o cadastro é manual.
   * VERCEL_DOMAIN_GIT_BRANCH liga o domínio a uma branch (ex.: develop no dev);
   * no Preview da Vercel, o padrão é a branch do próprio deploy.
   */
  VERCEL_API_TOKEN: z.string().regex(/^[A-Za-z0-9_-]{16,200}$/).optional().catch(undefined),
  VERCEL_PROJECT_ID: z.string().regex(/^[A-Za-z0-9_.-]{3,100}$/).optional().catch(undefined),
  VERCEL_TEAM_ID: z.string().regex(/^[A-Za-z0-9_-]{3,100}$/).optional().catch(undefined),
  VERCEL_DOMAIN_GIT_BRANCH: z.string().regex(/^[A-Za-z0-9._/-]{1,100}$/).optional().catch(undefined),
  /**
   * Assinaturas dos sites (Stripe Connect). Só no servidor. A chave secreta é
   * da conta da plataforma; cada organização conecta a própria conta Stripe.
   */
  STRIPE_SECRET_KEY: z.string().regex(/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/).optional().or(z.literal("").transform(() => undefined)),
  STRIPE_WEBHOOK_SECRET: z.string().regex(/^whsec_[A-Za-z0-9+/=]{10,}$/).optional().or(z.literal("").transform(() => undefined)),
  /** Percentual retido pela plataforma em cada cobrança (0 = nenhum). */
  STRIPE_PLATFORM_FEE_PERCENT: z.coerce.number().min(0).max(50).default(0).catch(0),
  /**
   * Chave secreta do Supabase (service_role), usada só pelo webhook e pelo
   * checkout do Stripe, que não têm usuário logado. Nunca vai ao navegador.
   */
  SUPABASE_SECRET_KEY: z.string().min(20).optional().or(z.literal("").transform(() => undefined)),
  SHARE_LINK_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "SHARE_LINK_KEY precisa ter 32 bytes em base64 (gere com o comando indicado em apps/web/.env.example).")
    .optional()
    .or(z.literal("").transform(() => undefined)),
})

export type PublicEnv = z.infer<typeof publicSchema>
export type ServerEnv = z.infer<typeof serverSchema>

export type EnvStatus = { ok: true; env: PublicEnv } | { ok: false; missing: string[] }

export function readPublicEnv(source: Record<string, string | undefined> = process.env): EnvStatus {
  const parsed = publicSchema.safeParse({
    NEXT_PUBLIC_APP_URL: resolveAppUrl(source),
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
