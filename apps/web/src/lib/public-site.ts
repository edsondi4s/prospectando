import "server-only"

import { type Database } from "@leadstudio/db"
import {
  applyCatalogItems,
  assetImageSchema,
  composeContextFor,
  INTEGRATION_PROVIDERS,
  type CatalogEntry,
  parseSiteDocument,
  parseSiteSettings,
  SCRIPT_PLACEMENTS,
  validIntegrationId,
  type IntegrationProviderId,
  type ScriptPlacement,
  type SiteDocument,
  type SiteSettings,
} from "@leadstudio/site-schema"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { cache } from "react"
import { z } from "zod"
import { publicEnv } from "./env"
import { logger } from "./logger"
import { parseSiteKey } from "./site-host"

/**
 * Cliente sem sessão (chave publicável, papel anon): os sites publicados só
 * leem pelas funções públicas do banco e nunca usam cookies do navegador.
 */
export function anonClient() {
  const env = publicEnv()
  return createSupabaseClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

/** Tag do cache das leituras de sites publicados (invalidada ao publicar, tirar do ar ou mudar domínios). */
export const PUBLISHED_SITES_TAG = "published-sites"
/** Segundos que uma leitura fica em cache (vale também para a ativação de domínio pelo worker). */
const SITE_CACHE_SECONDS = 60

/**
 * Cliente anônimo com cache do Next: a página do site não consulta o banco a
 * cada visita (menor tempo de resposta). Só para leituras públicas via GET.
 */
function cachedAnonClient() {
  const env = publicEnv()
  return createSupabaseClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, next: { revalidate: SITE_CACHE_SECONDS, tags: [PUBLISHED_SITES_TAG] } }),
    },
  })
}

export interface PublishedSite {
  siteId: string
  slug: string | null
  primaryHost: string | null
  publishedAt: string
  document: SiteDocument
  settings: SiteSettings
  integrations: { provider: IntegrationProviderId; id: string }[]
  scripts: { placement: ScriptPlacement; content: string }[]
}

const resultSchema = z.object({
  siteId: z.uuid(),
  slug: z.string().nullable(),
  primaryHost: z.string().nullable(),
  publishedAt: z.string(),
  snapshot: z.record(z.string(), z.unknown()),
})

const catalogEntrySchema = z.object({
  name: z.string().min(1).max(80),
  category: z.string().max(40),
  summary: z.string().min(1).max(200),
  description: z.string().max(2000),
  price: z.string().max(40),
  image: z.object({ assetId: z.uuid(), path: z.string(), width: z.number(), height: z.number() }).nullable(),
})

/** Itens do catálogo vindos do banco, no formato do site (foto validada como imagem enviada). */
export function parseCatalog(value: unknown): CatalogEntry[] {
  return list(value, catalogEntrySchema).map((e) => {
    const image = e.image ? assetImageSchema.safeParse({ kind: "asset", ...e.image }) : null
    return { name: e.name, category: e.category, summary: e.summary, description: e.description, price: e.price, image: image?.success ? image.data : null }
  })
}

const integrationSchema = z.object({ provider: z.enum(INTEGRATION_PROVIDERS), id: z.string() })
const scriptSchema = z.object({ placement: z.enum(SCRIPT_PLACEMENTS), content: z.string().max(20_000) })

function list<T>(value: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const parsed = schema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/**
 * Documento do site a partir do snapshot de uma publicação (que também traz
 * configurações, pixels e scripts — ignorados aqui).
 */
export function snapshotDocument(snapshot: unknown, siteId: string): SiteDocument | null {
  const s = snapshot && typeof snapshot === "object" ? (snapshot as Record<string, unknown>) : {}
  const doc = parseSiteDocument({
    schemaVersion: s.schemaVersion,
    language: s.language,
    business: s.business,
    theme: s.theme,
    globals: s.globals,
    pages: s.pages,
  })
  if (!doc.ok) {
    logger.error({ issues: doc.issues.slice(0, 5), siteId }, "snapshot publicado inválido")
    return null
  }
  return doc.document
}

const readPublicSite = cache(async (key: string): Promise<unknown> => {
  const target = parseSiteKey(key)
  if (!target) return null
  // GET (função `stable`): a resposta entra no cache de dados do Next.
  const { data, error } = await cachedAnonClient().rpc("public_site", target.slug ? { p_slug: target.slug } : { p_host: target.host }, { get: true })
  if (error) {
    logger.error({ err: error }, "falha ao carregar site publicado")
    throw new Error("Site temporariamente indisponível.")
  }
  return data
})

/** Site publicado fora do ar por falta de pagamento da assinatura. */
export async function isSiteSuspended(key: string): Promise<boolean> {
  const data = await readPublicSite(key)
  return z.object({ suspended: z.literal(true) }).safeParse(data).success
}

/** Site publicado pela chave interna da rota (subdomínio ou domínio). Uma leitura por requisição. */
export const loadPublishedSite = cache(async (key: string): Promise<PublishedSite | null> => {
  const data = await readPublicSite(key)
  if (!data) return null
  const parsed = resultSchema.safeParse(data)
  if (!parsed.success) return null
  const { snapshot } = parsed.data
  const snapshotDoc = snapshotDocument(snapshot, parsed.data.siteId)
  if (!snapshotDoc) return null
  // Catálogo: itens do cadastro entram na hora (sem publicar de novo).
  const catalog = parseCatalog((data as { catalog?: unknown }).catalog)
  const document = { ...snapshotDoc, pages: applyCatalogItems(snapshotDoc.pages, catalog, composeContextFor(snapshotDoc)) }
  return {
    siteId: parsed.data.siteId,
    slug: parsed.data.slug,
    primaryHost: parsed.data.primaryHost,
    publishedAt: parsed.data.publishedAt,
    document,
    settings: parseSiteSettings(snapshot.settings),
    integrations: list(snapshot.integrations, integrationSchema).filter((i) => validIntegrationId(i.provider, i.id)),
    scripts: list(snapshot.scripts, scriptSchema),
  }
})

/** Caminho da página a partir dos segmentos da rota (`[]` = início). */
export function pagePath(segments: string[] | undefined): string {
  const clean = (segments ?? []).map((s) => decodeURIComponent(s).toLowerCase())
  return clean.length ? `/${clean.join("/")}` : "/"
}
