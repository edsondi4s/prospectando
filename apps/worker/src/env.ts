import { z } from "zod"

const optional = <T extends z.ZodType>(schema: T) => schema.optional().or(z.literal("").transform(() => undefined))

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SUPABASE_URL: z.url(),
  SUPABASE_SECRET_KEY: z.string().min(20),
  REDIS_URL: z.string().regex(/^rediss?:\/\//, "REDIS_URL deve começar com redis:// ou rediss://"),
  ANTHROPIC_API_KEY: optional(z.string().min(20)),
  ANTHROPIC_MODEL: z.string().regex(/^[a-z0-9.-]{3,80}$/).default("claude-opus-5-5"),
  /** Provedor de IA. Vazio = o primeiro com chave: Anthropic, Gemini, OpenRouter. */
  AI_PROVIDER: optional(z.enum(["anthropic", "gemini", "openrouter"])),
  /** Google AI Studio (aistudio.google.com → Get API key): nível gratuito, sem cartão. */
  GEMINI_API_KEY: optional(z.string().min(20).max(200)),
  GEMINI_MODEL: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,80}$/).default("gemini-flash-latest"),
  GEMINI_MAX_TOKENS: z.coerce.number().int().min(1000).max(64000).default(32000),
  /** free = custo registrado como zero; paid = custo estimado pela tabela de preços. */
  GEMINI_TIER: z.enum(["free", "paid"]).default("free"),
  OPENROUTER_API_KEY: optional(z.string().min(20)),
  /** `openrouter/free` escolhe um modelo gratuito; ou um id como `fornecedor/modelo:free`. */
  OPENROUTER_MODEL: z.string().regex(/^[A-Za-z0-9._:/-]{3,80}$/).default("openrouter/free"),
  OPENROUTER_MAX_TOKENS: z.coerce.number().int().min(1000).max(64000).default(16000),
  /** Fotos e vídeos de banco licenciado (pexels.com/api, gratuito). Vazio = imagens como placeholder. */
  PEXELS_API_KEY: optional(z.string().min(20).max(200)),
  /** Fotos do Unsplash (unsplash.com/developers → Access Key). */
  UNSPLASH_ACCESS_KEY: optional(z.string().min(20).max(200)),
  /** Nome do app cadastrado no Unsplash (vai no crédito das fotos). */
  UNSPLASH_APP_NAME: z.string().regex(/^[a-z0-9_-]{1,40}$/i).default("leadstudio"),
  /** Fotos e vídeos do Pixabay (pixabay.com/api/docs); copiados para o Storage. */
  PIXABAY_API_KEY: optional(z.string().min(20).max(200)),
  /** Destino dos domínios personalizados (CNAME), ex.: sites.seudominio.com.br. Vazio = só confere o TXT. */
  SITES_CNAME_TARGET: optional(z.string().regex(/^[a-z0-9.-]{4,253}$/)),
  /** IPs aceitos em registro A (domínio raiz), separados por vírgula. */
  SITES_A_RECORDS: optional(z.string().regex(/^\d{1,3}(\.\d{1,3}){3}(,\s*\d{1,3}(\.\d{1,3}){3})*$/)),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
  /** Segundos sem heartbeat para considerar um job órfão. */
  STALE_AFTER_SECONDS: z.coerce.number().int().min(60).max(3600).default(120),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
})

export type WorkerEnv = z.infer<typeof schema>

/** Valida o ambiente; lista as variáveis ausentes sem nunca imprimir valores. */
export function readWorkerEnv(source: Record<string, string | undefined> = process.env): WorkerEnv {
  const parsed = schema.safeParse({
    ...source,
    SUPABASE_URL: source.SUPABASE_URL || source.NEXT_PUBLIC_SUPABASE_URL,
  })
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))]
    throw new Error(`Configuração do worker ausente ou inválida: ${fields.join(", ")}`)
  }
  return parsed.data
}
