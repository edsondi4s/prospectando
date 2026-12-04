import type { PipelineDeps } from "@leadstudio/ai"
import { createStockSources, resolveMedia, type StockSource, type StockStore } from "@leadstudio/ai/media"
import { STOCK_MEDIA_BUCKET } from "@leadstudio/site-schema"
import { createClient } from "@supabase/supabase-js"
import type { WorkerEnv } from "./env"

type MediaFn = NonNullable<PipelineDeps["media"]>

/** Busca de mídia para a organização do job (a cópia do Pixabay fica na pasta dela). */
export type MediaResolverFor = (orgId: string) => MediaFn

/**
 * Grava a cópia do Pixabay no bucket `stock-media` com a chave do servidor.
 * O mesmo id gera sempre o mesmo caminho: arquivo existente conta como sucesso.
 */
export function createStockStore(env: Pick<WorkerEnv, "SUPABASE_URL" | "SUPABASE_SECRET_KEY">): StockStore {
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return async (path, body, contentType) => {
    const { error } = await db.storage.from(STOCK_MEDIA_BUCKET).upload(path, body, { contentType, upsert: false, cacheControl: "31536000" })
    if (error && !/exists|duplicate/i.test(error.message)) throw new Error(`Falha ao gravar a cópia da mídia: ${error.message}`)
  }
}

/** Bancos configurados na ordem de preferência (Pexels, Unsplash, Pixabay). */
export function stockSources(env: WorkerEnv): StockSource[] {
  return createStockSources(env, { store: env.PIXABAY_API_KEY ? createStockStore(env) : undefined })
}

/**
 * Busca de fotos e vídeo nos bancos configurados (opcional). Sem nenhuma
 * chave, os sites saem com placeholders descritivos, como antes.
 */
export function createMediaResolver(env: WorkerEnv, onWarning?: (message: string, error: unknown) => void): MediaResolverFor | undefined {
  const sources = stockSources(env)
  if (sources.length === 0) return undefined
  return (orgId) => (request, signal) => resolveMedia(sources, request, { orgId, signal, onWarning })
}
